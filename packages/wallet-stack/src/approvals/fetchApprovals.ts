import { getCommonSpenders } from 'src/approvals/spenders'
import { NetworkId } from 'src/transactions/types'
import Logger from 'src/utils/Logger'
import { withTimeout } from 'src/utils/withTimeout'
import { publicClient } from 'src/viem'
import { networkIdToNetwork } from 'src/web3/networkConfig'
import {
  Address,
  concatHex,
  encodeFunctionData,
  erc20Abi,
  Hex,
  multicall3Abi,
  numberToHex,
  pad,
  parseAbi,
  size,
  sliceHex,
  toEventSelector,
  toFunctionSelector,
} from 'viem'

const TAG = 'approvals/fetchApprovals'

const APPROVAL_TOPIC = toEventSelector('Approval(address,address,uint256)')
const APPROVAL_FOR_ALL_TOPIC = toEventSelector('ApprovalForAll(address,address,bool)')

const collectionAbi = parseAbi(['function setApprovalForAll(address operator, bool approved)'])

// We read thousands of approvals. The viem multicall hashes the function signature again for each
// call, which blocks the app for many seconds, so we build the calls with these selectors.
const READ_SELECTORS = {
  token: toFunctionSelector('allowance(address,address)'),
  collection: toFunctionSelector('isApprovedForAll(address,address)'),
}
// Same address on all networks that we support
const MULTICALL3_ADDRESS = '0xcA11bde05977b3631167028862bE2a173976CA11'
const MAX_CALLS_PER_REQUEST = 900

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
  const calls = candidates.map(({ type, contract, spender }) => ({
    target: contract,
    allowFailure: true,
    callData: concatHex([READ_SELECTORS[type], pad(owner), pad(spender)]),
  }))
  const batches = Array.from({ length: Math.ceil(calls.length / MAX_CALLS_PER_REQUEST) }, (_, i) =>
    calls.slice(i * MAX_CALLS_PER_REQUEST, (i + 1) * MAX_CALLS_PER_REQUEST)
  )
  const responses = await Promise.all(
    batches.map((batch) =>
      publicClient[networkIdToNetwork[networkId]].readContract({
        address: MULTICALL3_ADDRESS,
        abi: multicall3Abi,
        functionName: 'aggregate3',
        args: [batch],
      })
    )
  )
  // Null when the call failed. An address without code gives an empty result.
  const values = responses
    .flat()
    .map(({ success, returnData }) =>
      success && size(returnData) >= 32 ? BigInt(sliceHex(returnData, 0, 32)) : null
    )

  const approvals = candidates.flatMap((candidate, i) => {
    const value = values[i]
    return value ? [{ ...candidate, amount: candidate.type === 'token' ? value : undefined }] : []
  })
  // A malicious contract can use all gas and make the calls after it fail, so don't hide failures
  return { approvals, complete: values.every((value) => value !== null) }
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
