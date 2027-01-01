import {
  handleProviderRequest,
  ProviderContext,
  toRpcError,
} from 'src/injectedProvider/handleProviderRequest'
import { NetworkId } from 'src/transactions/types'
import { publicClient } from 'src/viem'
import { mockAccount, mockAccount2 } from 'test/values'
import { RpcRequestError } from 'viem'

jest.mock('src/viem', () => ({ publicClient: { celo: { request: jest.fn() } } }))

const celoChainId = 44787

function createContext(overrides: Partial<ProviderContext> = {}): ProviderContext {
  return {
    walletAddress: mockAccount,
    isConnected: true,
    networkId: NetworkId['celo-alfajores'],
    connect: jest.fn(),
    disconnect: jest.fn(),
    switchNetwork: jest.fn(),
    requestSignature: jest.fn().mockResolvedValue({ result: '0xsigned' }),
    ...overrides,
  }
}

describe('handleProviderRequest', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('gives the address only after the user connects', async () => {
    const context = createContext({ isConnected: false })
    expect(await handleProviderRequest('eth_accounts', [], context)).toEqual([])
    expect(await handleProviderRequest('eth_requestAccounts', [], context)).toEqual([mockAccount])
    expect(context.connect).toHaveBeenCalledTimes(1)
  })

  it('does not give the address when the user rejects', async () => {
    const connect = jest.fn().mockRejectedValue(new Error('rejected'))
    await expect(
      handleProviderRequest(
        'eth_requestAccounts',
        [],
        createContext({ isConnected: false, connect })
      )
    ).rejects.toThrow('rejected')
  })

  it.each([
    ['eth_sendTransaction', [{ to: mockAccount2 }]],
    ['personal_sign', ['0x12', mockAccount]],
    ['personal_sign', [1, mockAccount]],
    ['personal_sign', [1, mockAccount2]],
    ['eth_signTypedData_v4', [mockAccount, '{}']],
  ])('does not ask for %s when the page is not connected', async (method, params) => {
    const context = createContext({ isConnected: false })
    await expect(handleProviderRequest(method, params, context)).rejects.toMatchObject({
      code: 4100,
    })
    expect(context.requestSignature).not.toHaveBeenCalled()
  })

  it('passes only known transaction fields', async () => {
    const context = createContext()
    const tx = { from: mockAccount.toLowerCase(), to: mockAccount2, input: '0x12', value: '0x1' }
    const result = await handleProviderRequest(
      'eth_sendTransaction',
      [{ ...tx, chainId: celoChainId, nonce: '0x1', authorizationList: [{}] }],
      context
    )
    expect(result).toBe('0xsigned')
    expect(context.requestSignature).toHaveBeenCalledWith('eth_sendTransaction', [
      { from: mockAccount, to: mockAccount2, data: '0x12', value: '0x1' },
    ])
  })

  it('signs hex with an odd length as text', async () => {
    const context = createContext()
    await handleProviderRequest('personal_sign', ['0x1', mockAccount], context)
    expect(context.requestSignature).toHaveBeenCalledWith('personal_sign', [
      '0x307831',
      mockAccount,
    ])
  })

  it('makes text messages hex, as the signing code expects', async () => {
    const context = createContext()
    await handleProviderRequest('personal_sign', ['hi', mockAccount], context)
    expect(context.requestSignature).toHaveBeenCalledWith('personal_sign', ['0x6869', mockAccount])
  })

  it.each([
    ['a transaction from another address', 'eth_sendTransaction', [{ from: mockAccount2 }], 4100],
    ['a transaction on another chain', 'eth_sendTransaction', [{ chainId: '0x1' }], -32602],
    ['a missing transaction', 'eth_sendTransaction', [], -32602],
    ['a message for another address', 'personal_sign', ['0x12', mockAccount2], 4100],
    [
      'typed data for another chain',
      'eth_signTypedData_v4',
      [mockAccount, JSON.stringify({ domain: { chainId: 1 } })],
      -32602,
    ],
    ['invalid typed data', 'eth_signTypedData_v4', [mockAccount, '{'], -32602],
    ['blind signatures', 'eth_sign', [mockAccount, '0x12'], 4200],
    ['unknown methods', 'debug_traceCall', [], 4200],
    ['invalid methods', undefined, [], -32602],
  ])('rejects %s', async (_, method, params, code) => {
    const context = createContext()
    await expect(handleProviderRequest(method, params, context)).rejects.toMatchObject({ code })
    expect(context.requestSignature).not.toHaveBeenCalled()
  })

  it('forwards read requests to the selected network', async () => {
    jest.mocked(publicClient.celo.request).mockResolvedValue('0x5' as never)
    expect(await handleProviderRequest('eth_blockNumber', undefined, createContext())).toBe('0x5')
    expect(publicClient.celo.request).toHaveBeenCalledWith({
      method: 'eth_blockNumber',
      params: [],
    })
  })

  it('switches only to supported chains', async () => {
    const context = createContext()
    await handleProviderRequest('wallet_switchEthereumChain', [{ chainId: '0xaef3' }], context)
    expect(context.switchNetwork).toHaveBeenCalledWith(NetworkId['celo-alfajores'])
    await expect(
      handleProviderRequest('wallet_switchEthereumChain', [{ chainId: '0x3e7' }], context)
    ).rejects.toMatchObject({ code: 4902 })
  })
})

describe('toRpcError', () => {
  it('keeps the revert data of the node but not the URL', () => {
    const error = new RpcRequestError({
      body: {},
      error: { code: 3, message: 'execution reverted', data: '0x08c379a0' } as any,
      url: 'https://node.example/secret',
    })
    const result = toRpcError(error)
    expect(result).toEqual({ code: 3, message: 'execution reverted', data: '0x08c379a0' })
    expect(toRpcError(new Error('https://node.example/secret')).message).toBe('Internal error')
  })
})
