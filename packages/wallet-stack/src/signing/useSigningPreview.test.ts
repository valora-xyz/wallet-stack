import { Grant } from 'src/signing/decodeGrants'
import { mergeGrants } from 'src/signing/useSigningPreview'
import { maxUint256 } from 'viem'

const grant = (amount: bigint | undefined, overrides: Partial<Grant> = {}): Grant => ({
  type: 'token',
  contract: '0x00000000000000000000000000000000000000aa',
  spender: '0x00000000000000000000000000000000000000bb',
  amount,
  isRevoke: amount === BigInt(0),
  ...overrides,
})

describe('mergeGrants', () => {
  it('keeps the requested amount when the transactions spend a part of it', () => {
    expect(mergeGrants([grant(BigInt(5))], [grant(BigInt(2))])).toEqual([grant(BigInt(5))])
  })

  it.each([
    ['a revoke', BigInt(0)],
    ['a small approval', BigInt(1)],
  ])('shows a larger simulated approval behind %s', (_, amount) => {
    expect(mergeGrants([grant(amount)], [grant(maxUint256)])).toEqual([grant(maxUint256)])
  })

  it('shows access to an NFT instead of a token amount', () => {
    const nft = grant(undefined, { type: 'nft' })
    expect(mergeGrants([grant(BigInt(5))], [nft])).toEqual([nft])
  })

  it('keeps all types of access to the same contract', () => {
    const collection = grant(undefined, { type: 'collection' })
    expect(mergeGrants([grant(BigInt(5))], [grant(BigInt(5)), collection])).toEqual([
      grant(BigInt(5)),
      collection,
    ])
  })
})
