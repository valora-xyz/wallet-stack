import {
  getAssetChanges,
  getSimulatedGrants,
  simulateAssetChanges,
} from 'src/signing/simulateAssetChanges'
import { NetworkId } from 'src/transactions/types'
import networkConfig from 'src/web3/networkConfig'
import { Address, encodeAbiParameters, Hex, pad, toEventSelector, parseAbiParameters } from 'viem'
import { simulateBlocks } from 'viem/actions'

jest.mock('viem/actions', () => ({
  ...jest.requireActual('viem/actions'),
  simulateBlocks: jest.fn(),
}))

const wallet: Address = '0x00000000000000000000000000000000000000aa'
const other: Address = '0x00000000000000000000000000000000000000bb'
const token: Address = '0x00000000000000000000000000000000000000cc'
const native: Address = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
const networkId = NetworkId['celo-alfajores']

const uint = (value: number) => encodeAbiParameters([{ type: 'uint256' }], [BigInt(value)])
const TRANSFER = toEventSelector('Transfer(address,address,uint256)')

function transfer(address: Address, from: Address, to: Address, value: number) {
  return { address, topics: [TRANSFER, pad(from), pad(to)] as [Hex, ...Hex[]], data: uint(value) }
}

describe('getAssetChanges', () => {
  it('adds up what enters and leaves the wallet, and puts what leaves first', () => {
    const logs = [
      transfer(token, other, wallet, 10),
      transfer(token, wallet, other, 3),
      transfer(native, wallet, other, 5),
      transfer(token, other, other, 100),
    ]
    expect(getAssetChanges(logs, wallet, networkId)).toEqual([
      { type: 'token', id: `${networkId}:native`, address: null, amount: BigInt(-5) },
      { type: 'token', id: `${networkId}:${token}`, address: token, amount: BigInt(7) },
    ])
  })

  it('combines native and ERC-20 transfers of CELO', () => {
    const logs = [
      transfer(native, wallet, other, 5),
      transfer(networkConfig.celoTokenAddress, wallet, other, 2),
    ]
    expect(getAssetChanges(logs, wallet, networkId)).toEqual([
      expect.objectContaining({ id: `${networkId}:native`, amount: BigInt(-7) }),
    ])
  })

  it('leaves out assets that come back in full', () => {
    const logs = [transfer(token, wallet, other, 5), transfer(token, other, wallet, 5)]
    expect(getAssetChanges(logs, wallet, networkId)).toEqual([])
  })

  it('reads NFT transfers', () => {
    const logs = [
      { address: token, topics: [TRANSFER, pad(wallet), pad(other), uint(99)] as any, data: '0x' },
      {
        address: other,
        topics: [
          toEventSelector('TransferSingle(address,address,address,uint256,uint256)'),
          pad(other),
          pad(other),
          pad(wallet),
        ] as any,
        data: encodeAbiParameters(
          [{ type: 'uint256' }, { type: 'uint256' }],
          [BigInt(99), BigInt(4)]
        ),
      },
    ] as any
    expect(getAssetChanges(logs, wallet, networkId)).toEqual([
      { type: 'nft', id: token, address: token, amount: BigInt(-1) },
      { type: 'nft', id: other, address: other, amount: BigInt(4) },
    ])
  })
})

describe('NFT swaps', () => {
  it('shows both sides when NFTs of the same collection are swapped', () => {
    const nft = (from: Address, to: Address, id: number) =>
      ({ address: token, topics: [TRANSFER, pad(from), pad(to), uint(id)], data: '0x' }) as any
    expect(
      getAssetChanges([nft(wallet, other, 1), nft(other, wallet, 2)], wallet, networkId)
    ).toEqual([
      expect.objectContaining({ type: 'nft', amount: BigInt(-1) }),
      expect.objectContaining({ type: 'nft', amount: BigInt(1) }),
    ])
  })
})

it('does not fail on malformed NFT events', () => {
  const data = encodeAbiParameters(parseAbiParameters('uint256[], uint256[]'), [[BigInt(1)], []])
  const topics = [
    toEventSelector('TransferBatch(address,address,address,uint256[],uint256[])'),
    pad(other),
    pad(other),
    pad(wallet),
  ]
  expect(getAssetChanges([{ address: token, topics, data } as any], wallet, networkId)).toEqual([])
})

describe('getSimulatedGrants', () => {
  const APPROVAL = toEventSelector('Approval(address,address,uint256)')
  const approval = (owner: Address, value: number) =>
    ({ address: token, topics: [APPROVAL, pad(owner), pad(other)], data: uint(value) }) as any

  it('finds access that is given inside of other calls', () => {
    const collectionApproval = {
      address: token,
      topics: [toEventSelector('ApprovalForAll(address,address,bool)'), pad(wallet), pad(other)],
      data: uint(1),
    } as any
    const nftApproval = {
      address: token,
      topics: [APPROVAL, pad(wallet), pad(other), uint(0)],
      data: '0x',
    } as any
    expect(
      getSimulatedGrants([approval(wallet, 5), collectionApproval, nftApproval], wallet)
    ).toEqual([
      expect.objectContaining({ type: 'token', spender: other, amount: BigInt(5) }),
      expect.objectContaining({ type: 'collection', spender: other }),
      expect.objectContaining({ type: 'nft', spender: other }),
    ])
  })

  it('ignores access that is used up, and approvals of others', () => {
    const logs = [approval(wallet, 5), approval(wallet, 0), approval(other, 5)]
    expect(getSimulatedGrants(logs, wallet)).toEqual([])
  })
})

describe('simulateAssetChanges', () => {
  const tx = { from: wallet, to: token, data: '0x' } as any

  it('returns the changes of all transactions', async () => {
    jest.mocked(simulateBlocks).mockResolvedValueOnce([
      {
        calls: [
          { status: 'success', logs: [transfer(token, wallet, other, 1)] },
          { status: 'success', logs: [transfer(token, wallet, other, 2)] },
        ],
      },
    ] as any)
    await expect(simulateAssetChanges([tx, tx], networkId)).resolves.toEqual({
      status: 'success',
      changes: [expect.objectContaining({ amount: BigInt(-3) })],
      grants: [],
    })
  })

  it('reports a revert when any transaction fails', async () => {
    jest
      .mocked(simulateBlocks)
      .mockResolvedValueOnce([
        { calls: [{ status: 'success', logs: [] }, { status: 'failure' }] },
      ] as any)
    await expect(simulateAssetChanges([tx, tx], networkId)).resolves.toEqual({ status: 'reverted' })
  })

  it('throws when the node does not support simulation', async () => {
    jest.mocked(simulateBlocks).mockRejectedValueOnce(new Error('method not found'))
    await expect(simulateAssetChanges([tx], networkId)).rejects.toThrow('method not found')
  })
})
