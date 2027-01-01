import { act, fireEvent, render, renderHook } from '@testing-library/react-native'
import React from 'react'
import { Platform } from 'react-native'
import { Provider } from 'react-redux'
import InjectedConnectRequest from 'src/injectedProvider/InjectedConnectRequest'
import { respondToInjectedRequest } from 'src/injectedProvider/injectedRequests'
import { useInjectedProvider } from 'src/injectedProvider/useInjectedProvider'
import { navigate, navigateBack, navigationRef } from 'src/navigator/NavigationService'
import { Screens } from 'src/navigator/Screens'
import { getDynamicConfigParams, getFeatureGate } from 'src/statsig'
import { Actions } from 'src/walletConnect/actions'
import { createMockStore } from 'test/utils'
import { mockAccount } from 'test/values'

jest.mock('src/statsig')
jest.mock('src/navigator/NavigationService', () => ({
  navigate: jest.fn(),
  navigateBack: jest.fn(),
  navigationRef: { current: { getCurrentRoute: jest.fn() } },
}))

const origin = 'https://dapp.example'

const mockRoute = (name: Screens) =>
  jest.mocked(navigationRef.current!.getCurrentRoute).mockReturnValue({ name, key: name })

function setup(state = {}) {
  const store = createMockStore({ web3: { account: mockAccount }, ...state })
  const injectJavaScript = jest.fn()
  const { result } = renderHook(
    () => useInjectedProvider({ current: { injectJavaScript } as any }),
    { wrapper: ({ children }: any) => <Provider store={store}>{children}</Provider> }
  )
  const script = result.current.injectedJavaScriptBeforeContentLoaded ?? ''
  const token = script.match(/token: "([^"]+)"/)?.[1]
  const send = (message: object, url = origin) =>
    result.current.onMessage?.({
      nativeEvent: { url, data: JSON.stringify({ token, id: '1', ...message }) },
    } as any)
  const connect = async () => {
    const request = send({ method: 'eth_requestAccounts' })
    const { requestId } = jest.mocked(navigate).mock.lastCall![1] as any
    respondToInjectedRequest(requestId, { result: true })
    await request
  }
  return { store, result, injectJavaScript, send, connect }
}

describe('useInjectedProvider', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    Platform.OS = 'android'
    mockRoute(Screens.WebViewScreen)
    jest.mocked(getFeatureGate).mockReturnValue(true)
  })

  it('does nothing when the feature is off', () => {
    jest.mocked(getFeatureGate).mockReturnValue(false)
    expect(setup().result.current).toEqual({})
  })

  it('answers only the site that asked', async () => {
    const { injectJavaScript, send } = setup()
    await send({ method: 'eth_chainId' })
    expect(injectJavaScript).toHaveBeenCalledTimes(1)
    expect(injectJavaScript.mock.calls[0][0]).toContain(`window.location.origin === "${origin}"`)
    expect(injectJavaScript.mock.calls[0][0]).toContain('{"id":"1","result":"0xaef3"}')
  })

  it.each([
    ['a wrong token', { token: 'x' }, origin],
    ['http pages', {}, 'http://dapp.example'],
    ['old Android web views that do not tell the sender', {}, `${origin}/`],
  ])('ignores messages with %s', async (_, message, url) => {
    const { injectJavaScript, send } = setup()
    await send({ method: 'eth_chainId', ...message }, url)
    expect(injectJavaScript).not.toHaveBeenCalled()
  })

  it('accepts full URLs on iOS, where they belong to the sender', async () => {
    Platform.OS = 'ios'
    const { injectJavaScript, send } = setup()
    await send({ method: 'eth_chainId' }, `${origin}/swap?a=1`)
    expect(injectJavaScript).toHaveBeenCalledTimes(1)
  })

  it('connects one site and not the others', async () => {
    const { injectJavaScript, send, connect } = setup()
    await connect()
    expect(navigate).toHaveBeenCalledWith(
      Screens.WalletConnectRequest,
      expect.objectContaining({ dappUrl: origin })
    )
    expect(injectJavaScript.mock.lastCall![0]).toContain(
      `"result":["${mockAccount.toLowerCase()}"]`
    )

    await send({ method: 'eth_accounts' }, 'https://other.example')
    expect(injectJavaScript.mock.lastCall![0]).toContain('"result":[]')
  })

  it('puts signature requests in the request queue and returns the answer', async () => {
    const { store, injectJavaScript, send, connect } = setup()
    await connect()
    const request = send({ method: 'personal_sign', params: ['0x12', mockAccount] })
    await act(jest.fn())
    const action: any = store.getActions().find(({ type }) => type === Actions.SESSION_PAYLOAD)
    expect(action.request).toMatchObject({
      topic: `injected:${origin}`,
      params: { chainId: 'eip155:44787', request: { method: 'personal_sign' } },
    })

    // Only one request at a time
    await send({ id: '2', method: 'personal_sign', params: ['0x13', mockAccount] })
    expect(injectJavaScript.mock.lastCall![0]).toContain('"id":"2","error":{"code":-32002')

    respondToInjectedRequest(action.request.id, { result: '0xsigned' })
    await request
    expect(injectJavaScript.mock.lastCall![0]).toContain('{"id":"1","result":"0xsigned"}')
  })

  it('does not replace a WalletConnect request', async () => {
    const { injectJavaScript, send } = setup({
      walletConnect: { pendingActions: [{}], pendingSessions: [], sessions: [] },
    })
    await send({ method: 'eth_requestAccounts' })
    expect(navigate).not.toHaveBeenCalled()
    expect(injectJavaScript.mock.lastCall![0]).toContain('"code":-32002')
  })

  it('does not ask while another screen covers the browser', async () => {
    mockRoute(Screens.SendConfirmation)
    const { send } = setup()
    await send({ method: 'eth_requestAccounts' })
    expect(navigate).not.toHaveBeenCalled()
  })

  it('stops asking after the user rejects several times', async () => {
    const { injectJavaScript, send } = setup()
    for (let i = 0; i < 3; i++) {
      const request = send({ method: 'eth_requestAccounts' })
      const { requestId } = jest.mocked(navigate).mock.lastCall![1] as any
      respondToInjectedRequest(requestId, { error: { code: 4001, message: '' } })
      await request
    }
    await send({ method: 'eth_requestAccounts' })
    expect(navigate).toHaveBeenCalledTimes(3)
    expect(injectJavaScript.mock.lastCall![0]).toContain('too many requests')
  })

  it('does not connect in demo mode', async () => {
    jest
      .mocked(getDynamicConfigParams)
      .mockReturnValue({ enabledInOnboarding: true, demoWalletAddress: mockAccount })
    const { injectJavaScript, send } = setup({
      web3: { account: null, demoModeEnabled: true },
    })
    await send({ method: 'eth_requestAccounts' })
    expect(navigate).toHaveBeenCalledWith(Screens.DemoModeAuthBlock)
    expect(injectJavaScript.mock.lastCall![0]).toContain('"code":4001')
  })
})

describe('InjectedConnectRequest', () => {
  const renderRequest = (requestId: number) =>
    render(
      <Provider store={createMockStore()}>
        <InjectedConnectRequest requestId={requestId} dappUrl={origin} />
      </Provider>
    )

  it('closes the sheet after the user accepts', () => {
    fireEvent.press(renderRequest(1).getByTestId('InjectedConnectRequest/Allow'))
    expect(navigateBack).toHaveBeenCalled()
  })

  it('rejects the request when the user closes the sheet', async () => {
    mockRoute(Screens.WebViewScreen)
    jest.mocked(getFeatureGate).mockReturnValue(true)
    const { send, injectJavaScript } = setup()
    const request = send({ method: 'eth_requestAccounts' })
    const { requestId } = jest.mocked(navigate).mock.lastCall![1] as any
    renderRequest(requestId).unmount()
    await request
    expect(injectJavaScript.mock.lastCall![0]).toContain('"code":4001')
  })
})
