import { fetchApprovals, getRevokeTransaction } from 'src/approvals/fetchApprovals'
import { getCommonSpenders } from 'src/approvals/spenders'
import { NetworkId } from 'src/transactions/types'
import { publicClient } from 'src/viem'
import { Address, decodeFunctionData, erc20Abi, pad, toEventSelector } from 'viem'

jest.mock('src/viem', () => ({
  publicClient: {
    celo: { request: jest.fn(), multicall: jest.fn(), getTransaction: jest.fn() },
    ethereum: { request: jest.fn(), multicall: jest.fn(), getTransaction: jest.fn() },
  },
}))

const owner: Address = '0x00000000000000000000000000000000000000aa'
const spender: Address = '0x00000000000000000000000000000000000000bb'
const listedToken: Address = '0x00000000000000000000000000000000000000cc'
const unlistedToken: Address = '0x00000000000000000000000000000000000000dd'
const celo = NetworkId['celo-alfajores']
const ethereum = NetworkId['ethereum-sepolia']
const client = jest.mocked(publicClient.celo) as any
const ethereumClient = jest.mocked(publicClient.ethereum) as any

const APPROVAL = toEventSelector('Approval(address,address,uint256)')
const APPROVAL_FOR_ALL = toEventSelector('ApprovalForAll(address,address,bool)')

function log(address: Address, topic = APPROVAL, extraTopics: string[] = []) {
  return {
    address,
    topics: [topic, pad(owner), pad(spender), ...extraTopics],
    transactionHash: `0x${address.slice(-2)}`,
  }
}
const ok = (result: unknown) => ({ status: 'success', result })
const failure = { status: 'failure', error: { functionName: 'allowance' } }
const requestFailure = { status: 'failure', error: { functionName: 'aggregate3' } }

describe('fetchApprovals', () => {
  beforeEach(() => {
    jest.resetAllMocks()
  })

  it('returns the approvals from the history that are still active', async () => {
    client.request.mockResolvedValue([
      log(listedToken),
      log(listedToken),
      log(unlistedToken, APPROVAL_FOR_ALL),
      log(unlistedToken, APPROVAL, [pad('0x1')]),
    ])
    client.multicall.mockResolvedValueOnce([ok(BigInt(5))]).mockResolvedValueOnce([ok(true)])
    client.getTransaction.mockResolvedValue({ from: owner })

    const result = await fetchApprovals(owner, { [celo]: [listedToken] }, [celo])

    expect(client.multicall.mock.calls[0][0].contracts).toHaveLength(1)
    expect(client.multicall.mock.calls[1][0].contracts).toHaveLength(1)
    expect(result).toEqual({
      approvals: [
        expect.objectContaining({ type: 'token', contract: listedToken, amount: BigInt(5) }),
        expect.objectContaining({
          type: 'collection',
          contract: unlistedToken,
          isUnverified: false,
        }),
      ],
      incompleteNetworkIds: [],
      failedNetworkIds: [],
    })
  })

  it('leaves out revoked approvals and marks approvals that the user did not send', async () => {
    client.request.mockResolvedValue([log(listedToken), log(unlistedToken)])
    client.multicall.mockResolvedValueOnce([ok(BigInt(0))]).mockResolvedValueOnce([ok(BigInt(5))])
    client.getTransaction.mockResolvedValue({ from: spender })

    const result = await fetchApprovals(owner, { [celo]: [listedToken] }, [celo])
    expect(result.approvals).toEqual([
      expect.objectContaining({ contract: unlistedToken, isUnverified: true }),
    ])
  })

  it('still lists known tokens when many fake approvals make the node slow', async () => {
    jest.useFakeTimers()
    client.request.mockResolvedValue([log(listedToken), log(unlistedToken)])
    client.multicall.mockResolvedValue([ok(BigInt(5))])
    client.getTransaction.mockReturnValue(new Promise(jest.fn()))

    const promise = fetchApprovals(owner, { [celo]: [listedToken] }, [celo])
    await jest.advanceTimersByTimeAsync(5_000)
    jest.useRealTimers()

    expect((await promise).approvals).toEqual([
      expect.objectContaining({ contract: listedToken }),
      expect.objectContaining({ contract: unlistedToken, isUnverified: true }),
    ])
  })

  it('says that the list is incomplete when an approval cannot be read', async () => {
    client.request.mockResolvedValue([log(unlistedToken)])
    client.multicall.mockResolvedValue([failure])

    const result = await fetchApprovals(owner, {}, [celo])
    expect(result).toMatchObject({ approvals: [], incompleteNetworkIds: [celo] })
  })

  it('does not wait for a network that never answers', async () => {
    jest.useFakeTimers()
    client.request.mockResolvedValue([log(listedToken)])
    client.multicall.mockResolvedValue([ok(BigInt(5))])
    ethereumClient.request.mockReturnValue(new Promise(jest.fn()))

    const promise = fetchApprovals(owner, { [celo]: [listedToken] }, [celo, ethereum])
    await jest.advanceTimersByTimeAsync(20_000)
    jest.useRealTimers()

    expect(await promise).toEqual({
      approvals: [expect.objectContaining({ contract: listedToken })],
      incompleteNetworkIds: [],
      failedNetworkIds: [ethereum],
    })
  })

  it('still lists known tokens when an unlisted contract breaks the request', async () => {
    client.request.mockResolvedValue([log(listedToken), log(unlistedToken)])
    client.multicall.mockResolvedValueOnce([ok(BigInt(5))]).mockResolvedValueOnce([requestFailure])

    const result = await fetchApprovals(owner, { [celo]: [listedToken] }, [celo])
    expect(result.approvals).toEqual([expect.objectContaining({ contract: listedToken })])
    expect(result.incompleteNetworkIds).toEqual([celo])
  })

  it('checks common spenders when the node has no full history', async () => {
    client.request.mockRejectedValue(new Error('query exceeds max block range'))
    const spenders = getCommonSpenders(celo)
    client.multicall.mockResolvedValue(spenders.map((_, i) => (i === 0 ? ok(BigInt(5)) : failure)))

    const result = await fetchApprovals(owner, { [celo]: [listedToken] }, [celo])
    expect(result).toEqual({
      approvals: [
        {
          type: 'token',
          networkId: celo,
          contract: listedToken,
          spender: spenders[0],
          amount: BigInt(5),
        },
      ],
      incompleteNetworkIds: [celo],
      failedNetworkIds: [],
    })
  })

  it('reports a network that fails and still returns the others', async () => {
    client.request.mockResolvedValue([log(listedToken)])
    client.multicall.mockResolvedValue([ok(BigInt(5))])
    ethereumClient.request.mockRejectedValue(new Error('offline'))
    ethereumClient.multicall.mockResolvedValue([failure, requestFailure])

    const result = await fetchApprovals(
      owner,
      { [celo]: [listedToken], [ethereum]: [listedToken] },
      [celo, ethereum]
    )
    expect(result.approvals).toHaveLength(1)
    expect(result.failedNetworkIds).toEqual([ethereum])
  })
})

it('creates revoke transactions', () => {
  const approval = { type: 'token', networkId: celo, contract: listedToken, spender } as const
  const { to, data } = getRevokeTransaction(approval)
  expect(to).toBe(listedToken)
  expect(decodeFunctionData({ abi: erc20Abi, data }).args).toEqual([
    expect.stringMatching(new RegExp(spender, 'i')),
    BigInt(0),
  ])
  expect(getRevokeTransaction({ ...approval, type: 'collection' }).data).toMatch(/^0xa22cb465/)
})
