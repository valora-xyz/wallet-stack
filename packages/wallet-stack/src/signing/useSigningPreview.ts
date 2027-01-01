import { useAsync } from 'react-async-hook'
import { useSelector } from 'src/redux/hooks'
import { decodeTransactionGrant, decodeTypedData, Grant } from 'src/signing/decodeGrants'
import { simulateAssetChanges, SimulationResult } from 'src/signing/simulateAssetChanges'
import { tokensByIdSelector } from 'src/tokens/selectors'
import { getTokenId } from 'src/tokens/utils'
import { NetworkId } from 'src/transactions/types'
import Logger from 'src/utils/Logger'
import { withTimeout } from 'src/utils/withTimeout'
import { publicClient } from 'src/viem'
import {
  getPreparedTransactions,
  SerializableTransactionRequest,
} from 'src/viem/preparedTransactionSerialization'
import { networkIdToNetwork, viemChainIdToNetworkId } from 'src/web3/networkConfig'
import { Address } from 'viem'

const TAG = 'signing/useSigningPreview'

// The user can't confirm while the preview loads, so give up quickly
const PREVIEW_TIMEOUT_MS = 8_000

// Personal wallets that use EIP-7702 have code that starts with this prefix
const EIP7702_CODE_PREFIX = '0xef0100'

export interface SigningPreviewData {
  isLoading: boolean
  // Where the request has effect. Undefined when we don't support the network.
  networkId: NetworkId | undefined
  isOtherNetwork: boolean
  grants: Grant[]
  // The request is typed data that we don't know how to read
  isUnreadable: boolean
  // Undefined while loading and for messages. Null when the simulation is not available.
  simulation?: SimulationResult | null
  // True when we couldn't complete one of the checks
  isUnavailable: boolean
  hasPersonalWalletSpender: boolean
}

async function isPersonalWallet(address: Address, networkId: NetworkId) {
  const code = await publicClient[networkIdToNetwork[networkId]].getCode({ address })
  return !code || code === '0x' || code.startsWith(EIP7702_CODE_PREFIX)
}

const isSameAccess = (a: Grant, b: Grant) => a.contract === b.contract && a.spender === b.spender

/**
 * True when the request already tells the user about everything that the simulation found. The
 * simulated amount can be lower, because the same transactions can spend a part of it.
 */
const isCovered = (simulated: Grant, requested: Grant) =>
  isSameAccess(simulated, requested) &&
  simulated.type === requested.type &&
  !requested.isRevoke &&
  (requested.amount === undefined ||
    (simulated.amount !== undefined && simulated.amount <= requested.amount))

/**
 * Combines the access in the request with the access that the simulation found. A later or nested
 * call can give more than the request shows. Then we show what the simulation found.
 */
export function mergeGrants(requested: Grant[], simulated: Grant[]): Grant[] {
  const accurate = requested.filter(
    (grant) => !simulated.some((other) => isSameAccess(other, grant) && !isCovered(other, grant))
  )
  return [
    ...accurate,
    ...simulated.filter((grant) => !accurate.some((other) => isCovered(grant, other))),
  ]
}

export function useSigningPreview({
  sessionNetworkId,
  transactions,
  typedData,
}: {
  sessionNetworkId: NetworkId | undefined
  transactions: SerializableTransactionRequest[]
  typedData?: string
}): SigningPreviewData {
  const preparedTransactions = getPreparedTransactions(transactions)
  const tokensById = useSelector(tokensByIdSelector)
  const decoded = typedData === undefined ? undefined : decodeTypedData(typedData)
  const networkId =
    decoded?.chainId === undefined ? sessionNetworkId : viemChainIdToNetworkId[decoded.chainId]

  const transactionGrants = preparedTransactions
    .flatMap((tx) => decodeTransactionGrant(tx) ?? [])
    .map((grant) => ({
      ...grant,
      // NFTs use the same function to give access to one NFT. There, 0 can be the id of the NFT.
      isRevoke:
        grant.isRevoke &&
        (grant.type === 'collection' ||
          (!!networkId && !!tokensById[getTokenId(networkId, grant.contract)])),
    }))
  const requestedGrants = [...(decoded?.grants ?? []), ...transactionGrants]

  const needsCheck =
    preparedTransactions.length > 0 || requestedGrants.some(({ isRevoke }) => !isRevoke)

  const asyncCheck = useAsync(async () => {
    if (!networkId || !needsCheck) {
      return undefined
    }
    const simulation = preparedTransactions.length
      ? await withTimeout(
          simulateAssetChanges(preparedTransactions, networkId),
          PREVIEW_TIMEOUT_MS
        ).catch((error) => {
          Logger.warn(TAG, 'Failed to simulate transactions', error)
          return null
        })
      : undefined
    const grants = mergeGrants(
      requestedGrants,
      simulation?.status === 'success' ? simulation.grants : []
    )
    const spenders = new Set(
      grants.filter(({ isRevoke }) => !isRevoke).map(({ spender }) => spender)
    )
    const hasPersonalWalletSpender = await withTimeout(
      Promise.all([...spenders].map((spender) => isPersonalWallet(spender, networkId))),
      PREVIEW_TIMEOUT_MS
    )
      .then((results) => results.some(Boolean))
      .catch((error) => {
        Logger.warn(TAG, 'Failed to check spenders', error)
        return null
      })
    return { simulation, grants, hasPersonalWalletSpender }
  }, [])

  return {
    // Plain messages have nothing to check, so they never wait
    isLoading: needsCheck && asyncCheck.loading,
    networkId,
    isOtherNetwork: networkId !== sessionNetworkId,
    grants: asyncCheck.result?.grants ?? requestedGrants,
    isUnreadable: !!decoded && (!decoded.grants || !networkId),
    simulation: asyncCheck.result?.simulation,
    isUnavailable:
      asyncCheck.result?.simulation === null ||
      asyncCheck.result?.hasPersonalWalletSpender === null,
    hasPersonalWalletSpender: !!asyncCheck.result?.hasPersonalWalletSpender,
  }
}
