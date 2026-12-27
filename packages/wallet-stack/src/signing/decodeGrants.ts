import Logger from 'src/utils/Logger'
import { Address, decodeFunctionData, Hex, isAddress, parseAbi } from 'viem'

const TAG = 'signing/decodeGrants'

// Permission for a spender to move the user's assets later, without asking again.
export interface Grant {
  // "nft" is access to one NFT, "collection" is access to all NFTs of a collection
  type: 'token' | 'nft' | 'collection'
  // Token or NFT collection contract
  contract: Address
  spender: Address
  // Smallest unit. Undefined for NFTs, collections and for permits without an amount (DAI style).
  amount?: bigint
  // True when the request removes access instead of giving it
  isRevoke: boolean
}

const grantAbi = parseAbi([
  'function approve(address spender, uint256 amount)',
  'function increaseAllowance(address spender, uint256 addedValue)',
  'function setApprovalForAll(address operator, bool approved)',
  // Permit2 on-chain approval
  'function approve(address token, address spender, uint160 amount, uint48 expiration)',
])

// 2^159. Dapps use different "max" values: 2^256-1, 2^160-1 (Permit2) or 2^255. No real balance
// comes near.
const UNLIMITED_THRESHOLD = BigInt(`0x8${'0'.repeat(39)}`)

// Real permits have a few items. A longer list can hide a harmful one, so we don't show it as readable.
const MAX_PERMIT_ITEMS = 20

export function isUnlimited(amount: bigint | undefined) {
  return amount === undefined || amount >= UNLIMITED_THRESHOLD
}

function tokenGrant(
  contract: Address,
  spender: Address,
  amount?: bigint,
  isRevoke = amount === BigInt(0)
): Grant {
  return {
    type: 'token',
    contract: contract.toLowerCase() as Address,
    spender: spender.toLowerCase() as Address,
    amount,
    isRevoke,
  }
}

export function decodeTransactionGrant(tx: { to?: Address | null; data?: Hex }): Grant | null {
  if (!tx.to || !tx.data) {
    return null
  }
  try {
    const { functionName, args } = decodeFunctionData({ abi: grantAbi, data: tx.data })
    if (functionName === 'setApprovalForAll') {
      const [operator, approved] = args
      return {
        type: 'collection',
        contract: tx.to.toLowerCase() as Address,
        spender: operator.toLowerCase() as Address,
        isRevoke: !approved,
      }
    }
    if (args.length === 4) {
      const [token, spender, amount] = args
      return tokenGrant(token, spender, amount)
    }
    const [spender, amount] = args
    // Adding 0 to an allowance removes nothing
    return functionName === 'increaseAllowance'
      ? tokenGrant(tx.to, spender, amount, false)
      : tokenGrant(tx.to, spender, amount)
  } catch {
    // Not one of the approval functions
    return null
  }
}

function toAddress(value: unknown): Address {
  if (typeof value !== 'string' || !isAddress(value, { strict: false })) {
    throw new Error('Expected an address in typed data')
  }
  return value
}

function toAmount(value: unknown): bigint {
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new Error('Expected an amount in typed data')
  }
  return BigInt(value)
}

/**
 * Keeps only the fields that the signature covers. EIP-712 signs what `types` declares and ignores
 * the rest, so a dapp can add extra fields to make an unlimited permit look harmless.
 */
function pickSignedFields(types: any, typeName: string, value: any): any {
  const arrayItemType = typeName.match(/^(.*)\[\d*\]$/)?.[1]
  if (arrayItemType) {
    if (!Array.isArray(value)) {
      throw new Error('Expected an array in typed data')
    }
    return value.map((item) => pickSignedFields(types, arrayItemType, item))
  }
  const fields = types[typeName]
  if (!fields) {
    return value
  }
  return Object.fromEntries(
    fields.map(({ name, type }: { name: string; type: string }) => [
      name,
      pickSignedFields(types, type, value[name]),
    ])
  )
}

function decodePermit(message: any, domain: any): Grant[] | null {
  if (!message.spender) {
    return null
  }
  const spender = toAddress(message.spender)

  // Permit2: "details" for allowances, "permitted" for one-time transfers. Both can be arrays.
  const permit2Items = message.details ?? message.permitted
  if (permit2Items) {
    const items = [permit2Items].flat()
    if (!items.length || items.length > MAX_PERMIT_ITEMS) {
      return null
    }
    return items.map((item) => {
      const [token, amount] = [toAddress(item.token), toAmount(item.amount)]
      // A one-time transfer of 0 doesn't change the allowance
      return message.details
        ? tokenGrant(token, spender, amount)
        : tokenGrant(token, spender, amount, false)
    })
  }

  const token = toAddress(domain?.verifyingContract)
  if (typeof message.allowed === 'boolean') {
    return [tokenGrant(token, spender, message.allowed ? undefined : BigInt(0))]
  }
  return message.value === undefined ? null : [tokenGrant(token, spender, toAmount(message.value))]
}

export interface DecodedTypedData {
  // Null when the payload is not a known permit, so that the caller can warn the user
  grants: Grant[] | null
  // The chain where the signature works. It can differ from the chain of the dapp session.
  chainId?: number
}

/**
 * Reads the grants in an EIP-712 payload: ERC-2612 and DAI permits, and all Permit2 variants.
 * Matches on the message shape, because Permit2 witness types can have any primary type name.
 */
export function decodeTypedData(typedData: string): DecodedTypedData {
  try {
    const { domain: rawDomain, message, types, primaryType } = JSON.parse(typedData)
    const domain = types?.EIP712Domain
      ? pickSignedFields(types, 'EIP712Domain', rawDomain ?? {})
      : rawDomain
    const chainId = domain?.chainId === undefined ? undefined : Number(domain.chainId)
    // With EIP712Domain as primary type, the message is not part of the signature
    if (!types?.[primaryType] || primaryType === 'EIP712Domain') {
      return { grants: null, chainId }
    }
    return { grants: decodePermit(pickSignedFields(types, primaryType, message), domain), chainId }
  } catch (error) {
    Logger.warn(TAG, 'Failed to decode typed data', error)
    return { grants: null }
  }
}
