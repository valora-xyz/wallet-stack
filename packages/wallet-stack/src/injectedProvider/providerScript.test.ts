import { getProviderScript } from 'src/injectedProvider/providerScript'

function createPage() {
  const target = new Map<string, ((event: any) => void)[]>()
  const page: any = {
    ReactNativeWebView: { postMessage: jest.fn() },
    addEventListener: (type: string, listener: () => void) =>
      target.set(type, [...(target.get(type) ?? []), listener]),
    dispatchEvent: (event: any) => target.get(event.type)?.forEach((l) => l(event)),
    Event: function (this: any, type: string) {
      this.type = type
    },
    CustomEvent: function (this: any, type: string, { detail }: any) {
      this.type = type
      this.detail = detail
    },
  }
  const run = () => new Function('window', getProviderScript({ token: 'tok', uuid: 'id' }))(page)
  const getMessage = (index = 0) =>
    JSON.parse(page.ReactNativeWebView.postMessage.mock.calls[index][0])
  return { page, run, getMessage }
}

describe('getProviderScript', () => {
  it('sends requests and resolves them with the answer of the same id', async () => {
    const { page, run, getMessage } = createPage()
    run()
    const first = page.ethereum.request({ method: 'eth_chainId' })
    const second = page.ethereum.request({ method: 'personal_sign', params: ['0x1'] })
    expect(getMessage(1)).toMatchObject({ token: 'tok', method: 'personal_sign', params: ['0x1'] })

    page.__injectedWalletReceive({ id: getMessage(1).id, error: { code: 4001, message: 'No' } })
    page.__injectedWalletReceive({ id: getMessage(0).id, result: '0xa4ec' })
    await expect(first).resolves.toBe('0xa4ec')
    await expect(second).rejects.toMatchObject({ code: 4001, message: 'No' })
  })

  it('announces the provider also to dapps that ask later', () => {
    const { page, run } = createPage()
    run()
    const onAnnounce = jest.fn()
    page.addEventListener('eip6963:announceProvider', onAnnounce)
    page.dispatchEvent({ type: 'eip6963:requestProvider' })
    expect(onAnnounce.mock.calls[0][0].detail).toMatchObject({
      info: { uuid: 'id', icon: expect.stringMatching(/^data:image/) },
      provider: page.ethereum,
    })
  })

  it('emits events until the listener is removed', () => {
    const { page, run } = createPage()
    run()
    const listener = jest.fn()
    page.ethereum.on('chainChanged', listener)
    page.__injectedWalletReceive({ event: 'chainChanged', data: '0x1' })
    page.ethereum.removeListener('chainChanged', listener)
    page.__injectedWalletReceive({ event: 'chainChanged', data: '0x2' })
    expect(listener.mock.calls).toEqual([['0x1']])
  })

  it('keeps the first provider when it runs twice', () => {
    const { page, run } = createPage()
    run()
    const provider = page.ethereum
    run()
    expect(page.ethereum).toBe(provider)
  })
})
