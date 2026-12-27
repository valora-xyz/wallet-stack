import { decodeTransactionGrant, decodeTypedData, isUnlimited } from 'src/signing/decodeGrants'
import { Address, encodeFunctionData, erc20Abi, maxUint160, maxUint256, parseAbi } from 'viem'

const token: Address = '0x00000000000000000000000000000000000000aa'
const spender: Address = '0x00000000000000000000000000000000000000bb'
const owner: Address = '0x00000000000000000000000000000000000000cc'

describe('decodeTransactionGrant', () => {
  const approve = (amount: bigint) =>
    encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, amount] })

  it('decodes an approval', () => {
    expect(decodeTransactionGrant({ to: token, data: approve(BigInt(5)) })).toEqual({
      type: 'token',
      contract: token,
      spender,
      amount: BigInt(5),
      isRevoke: false,
    })
  })

  it('decodes an approval of 0 as a revoke', () => {
    expect(decodeTransactionGrant({ to: token, data: approve(BigInt(0)) })?.isRevoke).toBe(true)
  })

  it('does not show an increase of 0 as a revoke', () => {
    const data = encodeFunctionData({
      abi: parseAbi(['function increaseAllowance(address, uint256)']),
      args: [spender, BigInt(0)],
    })
    expect(decodeTransactionGrant({ to: token, data })?.isRevoke).toBe(false)
  })

  it('decodes collection approvals', () => {
    const data = encodeFunctionData({
      abi: parseAbi(['function setApprovalForAll(address, bool)']),
      args: [spender, true],
    })
    expect(decodeTransactionGrant({ to: token, data })).toEqual({
      type: 'collection',
      contract: token,
      spender,
      isRevoke: false,
    })
  })

  it('uses the token in the arguments for Permit2 approvals', () => {
    const data = encodeFunctionData({
      abi: parseAbi(['function approve(address, address, uint160, uint48)']),
      args: [token, spender, maxUint160, 1],
    })
    expect(decodeTransactionGrant({ to: owner, data })).toMatchObject({ contract: token, spender })
  })

  it('returns null for other transactions', () => {
    const data = encodeFunctionData({
      abi: erc20Abi,
      functionName: 'transfer',
      args: [spender, BigInt(1)],
    })
    expect(decodeTransactionGrant({ to: token, data })).toBeNull()
    expect(decodeTransactionGrant({ to: token })).toBeNull()
    expect(decodeTransactionGrant({ to: token, data: '0xTEST' as any })).toBeNull()
  })
})

describe('decodeTypedData', () => {
  const field = (name: string, type: string) => ({ name, type })
  const details = [field('token', 'address'), field('amount', 'uint160')]
  const domain = { chainId: 42220, verifyingContract: token }
  const permit = {
    domain,
    primaryType: 'Permit',
    types: { Permit: [field('spender', 'address'), field('value', 'uint256')] },
    message: { spender, value: '7' },
  }

  it.each([
    ['ERC-2612', permit, BigInt(7)],
    ['hex amount', { ...permit, message: { spender, value: '0x7' } }, BigInt(7)],
    [
      'DAI',
      {
        domain,
        primaryType: 'Permit',
        types: { Permit: [field('spender', 'address'), field('allowed', 'bool')] },
        message: { spender, allowed: true },
      },
      undefined,
    ],
    [
      'Permit2 allowance',
      {
        domain,
        primaryType: 'PermitSingle',
        types: {
          PermitSingle: [field('details', 'Details'), field('spender', 'address')],
          Details: details,
        },
        message: { details: { token, amount: '7' }, spender },
      },
      BigInt(7),
    ],
    [
      'Permit2 batch transfer with witness',
      {
        domain,
        primaryType: 'PermitBatchWitnessTransferFrom',
        types: {
          PermitBatchWitnessTransferFrom: [
            field('permitted', 'Details[]'),
            field('spender', 'address'),
          ],
          Details: details,
        },
        message: { permitted: [{ token, amount: '7' }], spender },
      },
      BigInt(7),
    ],
  ])('decodes %s permits', (_, typedData, amount) => {
    expect(decodeTypedData(JSON.stringify(typedData))).toEqual({
      grants: [{ type: 'token', contract: token, spender, amount, isRevoke: false }],
      chainId: 42220,
    })
  })

  it.each([
    ['details', { details: { token, amount: '0' } }],
    ['allowed', { allowed: false }],
  ])('ignores the extra field "%s" that is not part of the signature', (_, decoy) => {
    const typedData = { ...permit, message: { ...permit.message, ...decoy } }
    expect(decodeTypedData(JSON.stringify(typedData)).grants).toEqual([
      expect.objectContaining({ amount: BigInt(7), isRevoke: false }),
    ])
  })

  it.each([
    ['unknown messages', { ...permit, types: { Permit: [field('contents', 'string')] } }],
    ['invalid addresses', { ...permit, message: { spender: 'me', value: '1' } }],
    ['messages that are not signed', { ...permit, primaryType: 'EIP712Domain' }],
    ['missing types', { ...permit, types: undefined }],
  ])('returns no grants for %s', (_, typedData) => {
    expect(decodeTypedData(JSON.stringify(typedData)).grants).toBeNull()
  })

  it('returns no grants for invalid JSON', () => {
    expect(decodeTypedData('{').grants).toBeNull()
  })
})

it('treats all common max values as unlimited', () => {
  expect(isUnlimited(maxUint256)).toBe(true)
  expect(isUnlimited(maxUint160)).toBe(true)
  expect(isUnlimited(undefined)).toBe(true)
  // 1 trillion tokens with 18 decimals
  expect(isUnlimited(BigInt(10) * BigInt('100000000000000000000000000000'))).toBe(false)
})
