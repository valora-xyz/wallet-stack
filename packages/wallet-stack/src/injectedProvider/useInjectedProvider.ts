import { WebViewMessageEvent } from '@valora/react-native-webview'
import { RefObject, useEffect, useMemo, useRef } from 'react'
import { Platform } from 'react-native'
import { useStore } from 'react-redux'
import { WebViewRef } from 'src/components/WebView'
import {
  handleProviderRequest,
  providerErrors,
  toRpcError,
} from 'src/injectedProvider/handleProviderRequest'
import {
  createInjectedRequest,
  InjectedResponse,
  waitForResponse,
} from 'src/injectedProvider/injectedRequests'
import { getProviderScript } from 'src/injectedProvider/providerScript'
import { navigate, navigationRef } from 'src/navigator/NavigationService'
import { Screens } from 'src/navigator/Screens'
import { useDispatch, useSelector } from 'src/redux/hooks'
import { RootState } from 'src/redux/reducers'
import { getFeatureGate } from 'src/statsig'
import { StatsigFeatureGates } from 'src/statsig/types'
import { NetworkId } from 'src/transactions/types'
import Logger from 'src/utils/Logger'
import { sessionPayload } from 'src/walletConnect/actions'
import { selectHasPendingState } from 'src/walletConnect/selectors'
import { WalletConnectRequestType } from 'src/walletConnect/types'
import networkConfig, {
  networkIdToNetwork,
  networkIdToWalletConnectChainId,
} from 'src/web3/networkConfig'
import { demoModeEnabledSelector, walletAddressSelector } from 'src/web3/selectors'
import { numberToHex } from 'viem'
import { v4 as uuidv4 } from 'uuid'

const TAG = 'injectedProvider/useInjectedProvider'

// A page can ask again right after a rejection, and the request sheet covers the close button of the
// browser. So stop asking after a few rejections in a row, until the user opens the browser again.
const MAX_REJECTIONS = 3

const USER_REJECTED_CODE = providerErrors.userRejected().code

/**
 * True when the browser is on the screen. The page keeps running below other screens, and there a
 * request could look like a part of the app.
 */
function isBrowserVisible() {
  const routeName = navigationRef.current?.getCurrentRoute()?.name
  // The request sheet is still the current route while it closes
  return routeName === Screens.WebViewScreen || routeName === Screens.WalletConnectRequest
}

/**
 * Origin of the frame that sent the message, or null if we can't trust it.
 */
export function getSenderOrigin(url: string): string | null {
  try {
    const { origin, protocol } = new URL(url)
    if (protocol !== 'https:') {
      return null
    }
    // Android gives the origin of the sender. But old versions of the Android WebView can't, and
    // there we get the full URL of the main page, also when an iframe sends the message.
    return Platform.OS === 'android' && url !== origin ? null : origin
  } catch {
    return null
  }
}

/**
 * Lets dapps in the in-app browser use the wallet directly, without WalletConnect. Connections last
 * until the browser closes.
 */
export function useInjectedProvider(webViewRef: RefObject<WebViewRef | null>) {
  const dispatch = useDispatch()
  const store = useStore<RootState>()
  const walletAddress = useSelector(walletAddressSelector)
  const demoModeEnabled = useSelector(demoModeEnabledSelector)

  const connectedOrigins = useRef(new Set<string>())
  const networkIds = useRef(new Map<string, NetworkId>())
  const hasPendingRequest = useRef(false)
  const rejections = useRef(0)

  const enabled = getFeatureGate(StatsigFeatureGates.ALLOW_INJECTED_PROVIDER) && !!walletAddress
  const token = useMemo(() => uuidv4(), [])
  const script = useMemo(() => getProviderScript({ token, uuid: uuidv4() }), [token])

  // A different wallet needs a new permission
  useEffect(() => {
    connectedOrigins.current.clear()
  }, [walletAddress])

  const send = (origin: string, message: object) => {
    // The page can change while a request waits, so check that the answer goes to the right site
    webViewRef.current?.injectJavaScript(
      `if (window.location.origin === ${JSON.stringify(origin)} && window.__injectedWalletReceive) {
        window.__injectedWalletReceive(${JSON.stringify(message)});
      }
      true;`
    )
  }

  const askUser = async (start: (id: number) => void): Promise<InjectedResponse> => {
    if (rejections.current >= MAX_REJECTIONS) {
      throw providerErrors.tooManyRejections()
    }
    // A new request would replace the one on the screen, also when that one is from WalletConnect
    if (
      hasPendingRequest.current ||
      selectHasPendingState(store.getState()) ||
      !isBrowserVisible()
    ) {
      throw providerErrors.alreadyPending()
    }
    hasPendingRequest.current = true
    try {
      const response = await waitForResponse(start)
      const isRejected = 'error' in response && response.error.code === USER_REJECTED_CODE
      rejections.current = isRejected ? rejections.current + 1 : 0
      return response
    } finally {
      hasPendingRequest.current = false
    }
  }

  const handleRequest = (origin: string, method: unknown, params: unknown) => {
    const networkId = networkIds.current.get(origin) ?? networkConfig.defaultNetworkId
    return handleProviderRequest(method, params, {
      walletAddress: walletAddress!,
      isConnected: connectedOrigins.current.has(origin),
      networkId,
      connect: async () => {
        if (demoModeEnabled) {
          navigate(Screens.DemoModeAuthBlock)
          throw providerErrors.userRejected()
        }
        const response = await askUser((requestId) =>
          navigate(Screens.WalletConnectRequest, {
            type: WalletConnectRequestType.InjectedConnect,
            requestId,
            dappUrl: origin,
          })
        )
        if ('error' in response) {
          throw providerErrors.userRejected()
        }
        connectedOrigins.current.add(origin)
        send(origin, { event: 'accountsChanged', data: [walletAddress] })
      },
      disconnect: () => {
        connectedOrigins.current.delete(origin)
        send(origin, { event: 'accountsChanged', data: [] })
      },
      switchNetwork: (newNetworkId) => {
        if (newNetworkId === networkId) {
          return
        }
        networkIds.current.set(origin, newNetworkId)
        const chainId = networkConfig.viemChain[networkIdToNetwork[newNetworkId]].id
        send(origin, { event: 'chainChanged', data: numberToHex(chainId) })
      },
      requestSignature: (signatureMethod, signatureParams) =>
        askUser((id) =>
          dispatch(
            sessionPayload(
              createInjectedRequest({
                id,
                origin,
                chainId: networkIdToWalletConnectChainId[networkId],
                method: signatureMethod,
                params: signatureParams,
              })
            )
          )
        ),
    })
  }

  const onMessage = async ({ nativeEvent }: WebViewMessageEvent) => {
    let message: any
    try {
      message = JSON.parse(nativeEvent.data)
    } catch {
      // Pages can also use the bridge for their own messages
      return
    }
    if (message?.token !== token || typeof message.id !== 'string') {
      return
    }
    const origin = getSenderOrigin(nativeEvent.url)
    if (!origin) {
      Logger.warn(TAG, 'Ignoring request, unknown sender')
      return
    }
    try {
      const result = await handleRequest(origin, message.method, message.params)
      send(origin, { id: message.id, result })
    } catch (error) {
      Logger.debug(TAG, `Request ${message.method} failed`, error)
      send(origin, { id: message.id, error: toRpcError(error) })
    }
  }

  return enabled ? { injectedJavaScriptBeforeContentLoaded: script, onMessage } : {}
}
