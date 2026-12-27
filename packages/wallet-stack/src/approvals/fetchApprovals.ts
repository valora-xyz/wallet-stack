import { getCommonSpenders } from 'src/approvals/spenders'
import { NetworkId } from 'src/transactions/types'
import Logger from 'src/utils/Logger'
import { withTimeout } from 'src/utils/withTimeout'
import { publicClient } from 'src/viem'
import { networkIdToNetwork } from 'src/web3/networkConfig'
import {
  Address,
  encodeFunctionData,
  erc20Abi,
  Hex,
  numberToHex,
  pad,
  parseAbi,
  sliceHex,
  toEventSelector,
} from 'viem'

const TAG = 'approvals/fetchApprovals'

const APPROVAL_TOPIC = toEventSelector('Approval(address,address,uint256)')
const APPROVAL_FOR_ALL_TOPIC = toEventSelector('ApprovalForAll(address,address,bool)')

const collectionAbi = parseAbi([
  'function isApprovedForAll(address owner, address operator) view returns (bool)',
  'function setApprovalForAll(address operator, bool approved)',
])

// Calldata bytes per multicall request. The viem default of 1 kB would give hundreds of requests.
const MULTICALL_BATCH_SIZE = 64 * 1024

// A scam token can emit any number of events, so limit the requests to verify them. Approvals over
// the limit stay on the list as unverified.
const MAX_APPROVALS_TO_VERIFY = 50
const MAX_TRANSACTIONS_TO_CHECK = 3
const UNLISTED_TIMEOUT_MS = 8_000
const VERIFY_TIMEOUT_MS = 5_000

// One slow network must not block the approvals of the others
const NETWORK_TIMEOUT_MS = 20_000

export interface Approval {
  type: 'token' | 'collection'
  networkId: NetworkId
  contract: Address
  spender: Address
  // Smallest unit, only for tokens
  amount?: bigint
  // We can't confirm that the user gave this approval
  isUnverified?: boolean
}

type Candidate = Omit<Approval, 'amount'> & { transactionHashes?: Hex[] }

export interface ApprovalsResult {
  approvals: Approval[]
  // Networks where some approvals can be missing from the list
  incompleteNetworkIds: NetworkId[]
  // Networks where nothing could be checked
  failedNetworkIds: NetworkId[]
}

export function getApprovalKey({ networkId, contract, spender }: Omit<Approval, 'amount'>) {
  return `${networkId}:${contract}:${spender}`
}

async function findCandidatesFromHistory(
  networkId: NetworkId,
  owner: Address
): Promise<Candidate[]> {
  const logs = await publicClient[networkIdToNetwork[networkId]].request(
    {
      method: 'eth_getLogs',
      params: [
        {
          fromBlock: numberToHex(0),
          toBlock: 'latest',
          topics: [[APPROVAL_TOPIC, APPROVAL_FOR_ALL_TOPIC], pad(owner)],
        },
      ],
    },
    { retryCount: 0 }
  )

  const candidates = logs
    // Approvals for one NFT have a 4th topic. They end when the NFT moves, so we don't list them.
    .filter(({ topics }) => topics.length === 3)
    .map(({ address, topics, transactionHash }): Candidate => {
      return {
        type: topics[0] === APPROVAL_TOPIC ? 'token' : 'collection',
        networkId,
        contract: address.toLowerCase() as Address,
        spender: sliceHex(topics[2] as Hex, 12).toLowerCase() as Address,
        transactionHashes: transactionHash ? [transactionHash] : [],
      }
    })
  const uniqueCandidates = candidates.reduce<Record<string, Candidate>>((acc, candidate) => {
    const key = `${candidate.type}:${getApprovalKey(candidate)}`
    const transactionHashes = [
      ...(acc[key]?.transactionHashes ?? []),
      ...(candidate.transactionHashes ?? []),
    ]
    return { ...acc, [key]: { ...candidate, transactionHashes } }
  }, {})
  return Object.values(uniqueCandidates)
}

async function readActiveApprovals(
  networkId: NetworkId,
  owner: Address,
  candidates: Candidate[]
): Promise<{ approvals: (Candidate & Approval)[]; complete: boolean }> {
  if (!candidates.length) {
    return { approvals: [], complete: true }
  }
  const results = await publicClient[networkIdToNetwork[networkId]].multicall({
    contracts: candidates.map(({ type, contract, spender }) =>
      type === 'token'
        ? ({
            address: contract,
            abi: erc20Abi,
            functionName: 'allowance',
            args: [owner, spender],
          } as const)
        : ({
            address: contract,
            abi: collectionAbi,
            functionName: 'isApprovedForAll',
            args: [owner, spender],
          } as const)
    ),
    allowFailure: true,
    batchSize: MULTICALL_BATCH_SIZE,
  })

  // Broken contracts fail one by one, and we can skip those. But when a whole request fails, viem
  // gives its error to each call in it. Then we don't know any result.
  const requestError = results.find(
    ({ error }) => (error as { functionName?: string } | undefined)?.functionName === 'aggregate3'
  )?.error
  if (requestError) {
    throw requestError
  }

  const approvals = candidates.flatMap((candidate, i) => {
    const { result } = results[i]
    if (!result) {
      return []
    }
    return [{ ...candidate, amount: typeof result === 'bigint' ? result : undefined }]
  })
  // A malicious contract can use all gas and make the calls after it fail, so don't hide failures
  return { approvals, complete: results.every(({ status }) => status === 'success') }
}

/**
 * Scam tokens emit fake approval events for any address, to make people interact with them. So we
 * mark approvals of tokens that we don't list, unless the user's wallet sent the approval.
 */
async function markUnverified(
  approvals: (Candidate & Approval)[],
  owner: Address
): Promise<Approval[]> {
  return Promise.all(
    approvals.map(async (approval, i) => {
      const { networkId, transactionHashes = [] } = approval
      if (i >= MAX_APPROVALS_TO_VERIFY) {
        return { ...approval, isUnverified: true }
      }
      const client = publicClient[networkIdToNetwork[networkId]]
      const senders = await Promise.all(
        transactionHashes.slice(-MAX_TRANSACTIONS_TO_CHECK).map((hash) =>
          withTimeout(client.getTransaction({ hash }), VERIFY_TIMEOUT_MS).then(
            ({ from }) => from.toLowerCase(),
            () => null
          )
        )
      )
      return { ...approval, isUnverified: !senders.includes(owner.toLowerCase()) }
    })
  )
}

async function fetchNetworkApprovals(
  networkId: NetworkId,
  owner: Address,
  tokenAddresses: Address[]
) {
  try {
    const candidates = await findCandidatesFromHistory(networkId, owner)
    const isListed = ({ contract }: Candidate) => tokenAddresses.includes(contract)
    // Read unlisted contracts separately. A malicious one can make the whole request fail.
    const [listed, unlisted] = await Promise.all([
      readActiveApprovals(networkId, owner, candidates.filter(isListed)),
      withTimeout(
        readActiveApprovals(
          networkId,
          owner,
          candidates.filter((candidate) => !isListed(candidate))
        ),
        UNLISTED_TIMEOUT_MS
      ).catch((error) => {
        Logger.warn(TAG, `Failed to read approvals of unlisted tokens on ${networkId}`, error)
        return null
      }),
    ])
    return {
      approvals: [...listed.approvals, ...(await markUnverified(unlisted?.approvals ?? [], owner))],
      complete: listed.complete && !!unlisted?.complete,
    }
  } catch (error) {
    // Expected on networks where the node limits the block range
    Logger.info(TAG, `No full approval history on ${networkId}, checking common spenders`, error)
  }
  const candidates = tokenAddresses.flatMap((contract) =>
    getCommonSpenders(networkId).map(
      (spender): Candidate => ({ type: 'token', networkId, contract, spender })
    )
  )
  const { approvals } = await readActiveApprovals(networkId, owner, candidates)
  return { approvals, complete: false }
}

export async function fetchApprovals(
  owner: Address,
  tokenAddressesByNetworkId: Partial<Record<NetworkId, Address[]>>,
  networkIds: NetworkId[]
): Promise<ApprovalsResult> {
  const results = await Promise.all(
    networkIds.map(async (networkId) => {
      try {
        const tokenAddresses = tokenAddressesByNetworkId[networkId] ?? []
        const result = await withTimeout(
          fetchNetworkApprovals(networkId, owner, tokenAddresses),
          NETWORK_TIMEOUT_MS
        )
        return { networkId, ...result }
      } catch (error) {
        Logger.error(TAG, `Failed to fetch approvals on ${networkId}`, error)
        return { networkId, approvals: null, complete: false }
      }
    })
  )

  return {
    approvals: results.flatMap(({ approvals }) => approvals ?? []),
    incompleteNetworkIds: results
      .filter(({ approvals, complete }) => approvals && !complete)
      .map(({ networkId }) => networkId),
    failedNetworkIds: results
      .filter(({ approvals }) => !approvals)
      .map(({ networkId }) => networkId),
  }
}

export function getRevokeTransaction({ type, contract, spender }: Approval) {
  return {
    to: contract,
    data:
      type === 'token'
        ? encodeFunctionData({
            abi: erc20Abi,
            functionName: 'approve',
            args: [spender, BigInt(0)],
          })
        : encodeFunctionData({
            abi: collectionAbi,
            functionName: 'setApprovalForAll',
            args: [spender, false],
          }),
  }
}
