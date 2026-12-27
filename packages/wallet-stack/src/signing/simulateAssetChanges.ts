import { Grant } from 'src/signing/decodeGrants'
import { getTokenId } from 'src/tokens/utils'
import { NetworkId } from 'src/transactions/types'
import { publicClient } from 'src/viem'
import { TransactionRequest } from 'src/viem/prepareTransactions'
import { networkIdToNetwork } from 'src/web3/networkConfig'
import { Address, decodeEventLog, Log, parseAbi, zeroAddress } from 'viem'
import { simulateBlocks } from 'viem/actions'

// Nodes report native transfers as ERC-20 transfer logs from this address
const NATIVE_TRANSFER_ADDRESS = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'

const erc20TransferAbi = parseAbi([
  'event Transfer(address indexed from, address indexed to, uint256 value)',
])
const nftTransferAbi = parseAbi([
  'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)',
  'event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)',
  'event TransferBatch(address indexed operator, address indexed from, address indexed to, uint256[] ids, uint256[] values)',
])

const approvalAbi = parseAbi([
  'event Approval(address indexed owner, address indexed spender, uint256 value)',
])
const nftApprovalAbi = parseAbi([
  'event Approval(address indexed owner, address indexed spender, uint256 indexed tokenId)',
  'event ApprovalForAll(address indexed owner, address indexed spender, bool approved)',
])

type TransactionLog = Pick<Log, 'address' | 'topics' | 'data'>

export interface AssetChange {
  type: 'token' | 'nft'
  // tokenId for tokens, contract address for NFTs
  id: string
  address: Address | null
  // Smallest unit for tokens, number of items for NFTs. Negative when it leaves the wallet.
  amount: bigint
}

export type SimulationResult =
  | { status: 'success'; changes: AssetChange[]; grants: Grant[] }
  | { status: 'reverted' }

function decodeTransfer(log: TransactionLog) {
  const { topics, data } = log
  try {
    const { args } = decodeEventLog({ abi: erc20TransferAbi, topics, data })
    return [{ type: 'token' as const, from: args.from, to: args.to, amount: args.value, nftId: '' }]
  } catch {
    // Not an ERC-20 transfer
  }
  try {
    const event = decodeEventLog({ abi: nftTransferAbi, topics, data })
    const { from, to } = event.args
    const items =
      event.eventName === 'Transfer'
        ? [{ nftId: event.args.tokenId, amount: BigInt(1) }]
        : event.eventName === 'TransferSingle'
          ? [{ nftId: event.args.id, amount: event.args.value }]
          : event.args.ids.map((nftId, i) => ({
              nftId,
              // A malformed event can have fewer values than ids
              amount: event.args.values[i] ?? BigInt(0),
            }))
    return items.map((item) => ({ type: 'nft' as const, from, to, ...item }))
  } catch {
    return []
  }
}

function decodeApproval({ topics, data }: TransactionLog) {
  try {
    const { args } = decodeEventLog({ abi: approvalAbi, topics, data })
    const { owner, spender, value: amount } = args
    return { type: 'token' as const, owner, spender, amount, isRevoke: amount === BigInt(0) }
  } catch {
    // Not an ERC-20 approval
  }
  try {
    const { eventName, args } = decodeEventLog({ abi: nftApprovalAbi, topics, data })
    const { owner, spender } = args
    return eventName === 'Approval'
      ? { type: 'nft' as const, owner, spender, isRevoke: spender === zeroAddress }
      : { type: 'collection' as const, owner, spender, isRevoke: !args.approved }
  } catch {
    return null
  }
}

function sumAmounts<T extends { amount: bigint }>(items: T[], getKey: (item: T) => string): T[] {
  const totals = items.reduce<Record<string, T>>((acc, item) => {
    const key = getKey(item)
    return { ...acc, [key]: { ...item, amount: (acc[key]?.amount ?? BigInt(0)) + item.amount } }
  }, {})
  return Object.values(totals).filter(({ amount }) => amount !== BigInt(0))
}

export function getAssetChanges(
  logs: TransactionLog[],
  walletAddress: Address,
  networkId: NetworkId
): AssetChange[] {
  const wallet = walletAddress.toLowerCase()

  const transfers = logs.flatMap((log) => {
    const logAddress = log.address.toLowerCase() as Address
    const address = logAddress === NATIVE_TRANSFER_ADDRESS ? null : logAddress
    return decodeTransfer(log).map(({ type, from, to, amount, nftId }) => ({
      type,
      address,
      // CELO is both native and ERC-20. getTokenId gives the same id for both, so they add up below.
      id: type === 'token' ? getTokenId(networkId, address ?? undefined) : logAddress,
      nftId,
      amount:
        (to.toLowerCase() === wallet ? amount : BigInt(0)) -
        (from.toLowerCase() === wallet ? amount : BigInt(0)),
    }))
  })

  // NFTs of one collection are not equal, so one that leaves doesn't cancel out one that enters
  const netTransfers = sumAmounts(transfers, ({ type, id, nftId }) => `${type}:${id}:${nftId}`)
  return sumAmounts(
    netTransfers,
    ({ type, id, amount }) => `${type}:${id}:${amount < BigInt(0) ? 'out' : 'in'}`
  )
    .map(({ type, id, address, amount }) => ({ type, id, address, amount }))
    .sort((x, y) => (x.amount < y.amount ? -1 : 1))
}

/**
 * Reads the access that the transactions give, also when it happens inside of another call.
 */
export function getSimulatedGrants(logs: TransactionLog[], walletAddress: Address): Grant[] {
  const wallet = walletAddress.toLowerCase()
  const grants = logs.flatMap((log) => {
    const contract = log.address.toLowerCase() as Address
    const decoded = decodeApproval(log)
    if (!decoded || decoded.owner.toLowerCase() !== wallet) {
      return []
    }
    const { type, amount, isRevoke } = decoded
    const spender = decoded.spender.toLowerCase() as Address
    return [{ type, contract, spender, amount, isRevoke }]
  })
  // Later events replace earlier ones for the same spender
  const lastGrants = new Map(
    grants.map((grant) => [`${grant.type}:${grant.contract}:${grant.spender}`, grant])
  )
  return [...lastGrants.values()].filter(({ isRevoke }) => !isRevoke)
}

/**
 * Runs the transactions in order on top of the latest block, without sending them, and returns what
 * enters and leaves the wallet, and who gets access to it. Network fees are not included. Throws if the node can't simulate.
 */
export async function simulateAssetChanges(
  transactions: TransactionRequest[],
  networkId: NetworkId
): Promise<SimulationResult> {
  const walletAddress = transactions[0]?.from
  if (!walletAddress) {
    throw new Error('Missing sender address')
  }
  const [block] = await simulateBlocks(publicClient[networkIdToNetwork[networkId]], {
    blocks: [
      {
        calls: transactions.map(({ to, data, value, gas }) => ({
          account: walletAddress,
          to,
          data,
          value,
          gas,
        })),
      },
    ],
    traceTransfers: true,
  })

  if (block.calls.some((result) => result.status !== 'success')) {
    return { status: 'reverted' }
  }
  const logs = block.calls.flatMap((result) => result.logs ?? [])
  return {
    status: 'success',
    changes: getAssetChanges(logs, walletAddress, networkId),
    grants: getSimulatedGrants(logs, walletAddress),
  }
}
