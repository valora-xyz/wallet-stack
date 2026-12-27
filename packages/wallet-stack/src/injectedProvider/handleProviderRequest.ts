import { InjectedResponse, RpcError } from 'src/injectedProvider/injectedRequests'
import { NetworkId } from 'src/transactions/types'
import { publicClient } from 'src/viem'
import { SupportedActions } from 'src/walletConnect/constants'
import networkConfig, { networkIdToNetwork, viemChainIdToNetworkId } from 'src/web3/networkConfig'
import { getSupportedNetworkIds } from 'src/web3/utils'
import { BaseError, Hex, isHex, numberToHex, stringToHex } from 'viem'

// Methods that only read public data
const READ_METHODS = [
  'eth_blockNumber',
  'eth_call',
  'eth_estimateGas',
  'eth_feeHistory',
  'eth_gasPrice',
  'eth_getBalance',
  'eth_getBlockByHash',
  'eth_getBlockByNumber',
  'eth_getCode',
  'eth_getLogs',
  'eth_getStorageAt',
  'eth_getTransactionByHash',
  'eth_getTransactionCount',
  'eth_getTransactionReceipt',
  'eth_maxPriorityFeePerGas',
]

export class ProviderError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown
  ) {
    super(message)
  }
}

export const providerErrors = {
  userRejected: () => new ProviderError(4001, 'User rejected the request'),
  unauthorized: () => new ProviderError(4100, 'Connect the wallet first'),
  unsupportedMethod: () => new ProviderError(4200, 'Unsupported method'),
  unsupportedChain: () => new ProviderError(4902, 'Unsupported chain'),
  alreadyPending: () => new ProviderError(-32002, 'Another request is waiting for the user'),
  tooManyRejections: () => new ProviderError(4001, 'The user rejected too many requests'),
  invalidParams: (message: string) => new ProviderError(-32602, message),
}

export interface ProviderContext {
  walletAddress: string
  isConnected: boolean
  networkId: NetworkId
  connect(): Promise<void>
  disconnect(): void
  switchNetwork(networkId: NetworkId): void
  requestSignature(method: SupportedActions, params: unknown[]): Promise<InjectedResponse>
}

function getChainId(networkId: NetworkId): number {
  return networkConfig.viemChain[networkIdToNetwork[networkId]].id
}

function assertChain(chainId: unknown, networkId: NetworkId) {
  if (chainId !== undefined && Number(chainId) !== getChainId(networkId)) {
    throw providerErrors.invalidParams('The chain of the request is not the selected chain')
  }
}

function assertWallet(address: unknown, walletAddress: string) {
  if (typeof address !== 'string' || address.toLowerCase() !== walletAddress.toLowerCase()) {
    throw providerErrors.unauthorized()
  }
}

function getTransactionParams(tx: any, { walletAddress, networkId }: ProviderContext) {
  if (!tx || typeof tx !== 'object') {
    throw providerErrors.invalidParams('Expected a transaction')
  }
  assertWallet(tx.from ?? walletAddress, walletAddress)
  assertChain(tx.chainId, networkId)
  // Only take the fields that we know, so that a dapp can't set something that we don't show
  const { to, value, gas, maxFeePerGas, maxPriorityFeePerGas } = tx
  const data = tx.data ?? tx.input
  return [{ from: walletAddress, to, value, data, gas, maxFeePerGas, maxPriorityFeePerGas }]
}

function getMessageParams([message, address]: unknown[], { walletAddress }: ProviderContext) {
  assertWallet(address, walletAddress)
  if (typeof message !== 'string') {
    throw providerErrors.invalidParams('Expected a message')
  }
  // Hex with an odd length is not valid data, so sign it as text. Otherwise the user sees one message
  // and signs another.
  const isData = isHex(message) && message.length % 2 === 0
  return [isData ? message : stringToHex(message), walletAddress]
}

function getTypedDataParams([address, data]: unknown[], context: ProviderContext) {
  assertWallet(address, context.walletAddress)
  let typedData: any
  try {
    typedData = typeof data === 'string' ? JSON.parse(data) : data
  } catch {
    // Handled below
  }
  if (!typedData || typeof typedData !== 'object') {
    throw providerErrors.invalidParams('Expected typed data')
  }
  assertChain(typedData.domain?.chainId, context.networkId)
  return [context.walletAddress, JSON.stringify(typedData)]
}

const SIGNATURE_METHODS: string[] = [
  SupportedActions.eth_sendTransaction,
  SupportedActions.personal_sign,
  SupportedActions.eth_signTypedData_v4,
]

function getSignatureParams(method: string, params: unknown[], context: ProviderContext) {
  switch (method) {
    case SupportedActions.eth_sendTransaction:
      return getTransactionParams(params[0], context)
    case SupportedActions.personal_sign:
      return getMessageParams(params, context)
    default:
      return getTypedDataParams(params, context)
  }
}

async function requestSignature(method: string, params: unknown[], context: ProviderContext) {
  const response = await context.requestSignature(method as SupportedActions, params)
  if ('error' in response) {
    throw new ProviderError(response.error.code, response.error.message)
  }
  return response.result
}

export async function handleProviderRequest(
  method: unknown,
  rawParams: unknown,
  context: ProviderContext
): Promise<unknown> {
  if (typeof method !== 'string') {
    throw providerErrors.invalidParams('Expected a method')
  }
  const params: any[] = Array.isArray(rawParams) ? rawParams : []

  if (READ_METHODS.includes(method)) {
    return publicClient[networkIdToNetwork[context.networkId]].request({ method, params } as any)
  }

  switch (method) {
    case 'eth_chainId':
      return numberToHex(getChainId(context.networkId))
    case 'net_version':
      return getChainId(context.networkId).toString()
    case 'eth_accounts':
      return context.isConnected ? [context.walletAddress] : []
    case 'eth_requestAccounts':
      if (!context.isConnected) {
        await context.connect()
      }
      return [context.walletAddress]
    case 'wallet_revokePermissions':
      context.disconnect()
      return null
    // We can't add chains, but dapps also use this to switch to a chain that the wallet has
    case 'wallet_addEthereumChain':
    case 'wallet_switchEthereumChain': {
      const networkId = viemChainIdToNetworkId[Number(params[0]?.chainId)]
      if (!networkId || !getSupportedNetworkIds().includes(networkId)) {
        throw providerErrors.unsupportedChain()
      }
      context.switchNetwork(networkId)
      return null
    }
  }

  if (!SIGNATURE_METHODS.includes(method)) {
    throw providerErrors.unsupportedMethod()
  }
  // Check this before the parameters. Different errors would tell the page if it guessed the address.
  if (!context.isConnected) {
    throw providerErrors.unauthorized()
  }
  return requestSignature(method, getSignatureParams(method, params, context), context)
}

/**
 * Dapps need the code and the data of node errors, for example to read why a call reverts. Other
 * details stay in the app, because error messages can contain the URL of the node.
 */
export function toRpcError(error: unknown): RpcError {
  if (error instanceof ProviderError) {
    return { code: error.code, message: error.message, data: error.data }
  }
  const nodeError =
    error instanceof BaseError
      ? (error.walk((e) => typeof (e as any)?.code === 'number') as {
          code: number
          details?: string
          data?: Hex
        } | null)
      : null
  return nodeError
    ? { code: nodeError.code, message: nodeError.details ?? 'Request failed', data: nodeError.data }
    : { code: -32603, message: 'Internal error' }
}
