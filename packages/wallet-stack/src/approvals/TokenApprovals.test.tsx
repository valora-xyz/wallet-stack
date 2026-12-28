import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import * as React from 'react'
import { Provider } from 'react-redux'
import { Approval, fetchApprovals } from 'src/approvals/fetchApprovals'
import TokenApprovals from 'src/approvals/TokenApprovals'
import { CANCELLED_PIN_INPUT } from 'src/pincode/authentication'
import { prepareTransactions } from 'src/public/prepareTransactions'
import { sendTransactions } from 'src/public/sendTransactions'
import { NetworkId } from 'src/transactions/types'
import { publicClient } from 'src/viem'
import { createMockStore } from 'test/utils'
import { mockAccount, mockCeloTokenBalance, mockCusdAddress } from 'test/values'
import { Address, maxUint256 } from 'viem'

jest.mock('src/analytics/AppAnalytics')
jest.mock('src/approvals/fetchApprovals', () => ({
  ...jest.requireActual('src/approvals/fetchApprovals'),
  fetchApprovals: jest.fn(),
}))
jest.mock('src/public/prepareTransactions')
jest.mock('src/public/sendTransactions')
jest.mock('src/viem', () => ({
  publicClient: { celo: { waitForTransactionReceipt: jest.fn() } },
}))

const networkId = NetworkId['celo-alfajores']
const approval: Approval = {
  type: 'token',
  networkId,
  contract: mockCusdAddress as Address,
  spender: '0x000000000022d473030f116ddee9f6b43ac78ba3',
  amount: maxUint256,
}
const found = { approvals: [approval], incompleteNetworkIds: [], failedNetworkIds: [] }
const nothingFound = { ...found, approvals: [] }
const preparedTransactions = {
  type: 'possible' as const,
  transactions: [
    {
      from: mockAccount as Address,
      to: mockCusdAddress as Address,
      gas: BigInt(1),
      maxFeePerGas: BigInt(1),
      _baseFeePerGas: BigInt(1),
    },
  ],
  feeCurrency: mockCeloTokenBalance,
}

function renderScreen() {
  const store = createMockStore({ web3: { account: mockAccount } })
  return { store, ...render(<Provider store={store}>{<TokenApprovals />}</Provider>) }
}

describe('TokenApprovals', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(fetchApprovals).mockResolvedValue(found)
    jest.mocked(prepareTransactions).mockResolvedValue(preparedTransactions)
    jest.mocked(sendTransactions).mockResolvedValue(['0x1'])
    jest
      .mocked(publicClient.celo.waitForTransactionReceipt)
      .mockResolvedValue({ status: 'success' } as any)
  })

  it('lists approvals with known names', async () => {
    const { findAllByText, getByText, queryByTestId } = renderScreen()
    expect((await findAllByText('cUSD')).length).toBeGreaterThan(0)
    expect(getByText(/"spender":"Uniswap Permit2"/)).toBeTruthy()
    expect(getByText('tokenApprovals.unlimited')).toBeTruthy()
    expect(queryByTestId('TokenApprovals/Incomplete')).toBeFalsy()
  })

  it('only says that there are no approvals when it checked everything', async () => {
    jest.mocked(fetchApprovals).mockResolvedValue(nothingFound)
    const { findByText } = renderScreen()
    expect(await findByText('tokenApprovals.empty')).toBeTruthy()
  })

  it('tells the user when the list can be incomplete', async () => {
    jest
      .mocked(fetchApprovals)
      .mockResolvedValue({ ...nothingFound, incompleteNetworkIds: [networkId] })
    const { findByText, getByTestId } = renderScreen()
    expect(await findByText('tokenApprovals.emptyIncomplete')).toBeTruthy()
    expect(getByTestId('TokenApprovals/Incomplete')).toBeTruthy()
  })

  it('shows networks that failed', async () => {
    jest
      .mocked(fetchApprovals)
      .mockResolvedValue({ ...nothingFound, failedNetworkIds: [networkId] })
    const { findByTestId } = renderScreen()
    expect(await findByTestId('TokenApprovals/Failed')).toBeTruthy()
  })

  it('revokes an approval and refreshes the list after confirmation', async () => {
    const { findByTestId, getByTestId } = renderScreen()
    fireEvent.press(await findByTestId('TokenApprovals/Item'))
    await waitFor(() => expect(getByTestId('TokenApprovals/Revoke')).toBeEnabled())
    expect(prepareTransactions).toHaveBeenCalledWith({
      networkId,
      transactionRequests: [
        { to: mockCusdAddress, data: expect.stringMatching(/^0x095ea7b3.*0{64}$/) },
      ],
    })

    await act(async () => {
      fireEvent.press(getByTestId('TokenApprovals/Revoke'))
    })
    expect(sendTransactions).toHaveBeenCalledWith(preparedTransactions)
    await waitFor(() => expect(fetchApprovals).toHaveBeenCalledTimes(2))
  })

  it.each([
    ['shows an error when the transaction reverts', { status: 'reverted' }, true],
    ['shows no error when the user cancels the PIN', null, false],
  ])('%s', async (_, receipt, showsError) => {
    if (receipt) {
      jest.mocked(publicClient.celo.waitForTransactionReceipt).mockResolvedValue(receipt as any)
    } else {
      jest.mocked(sendTransactions).mockRejectedValue(CANCELLED_PIN_INPUT)
    }
    const { findByTestId, getByTestId, queryByTestId } = renderScreen()
    fireEvent.press(await findByTestId('TokenApprovals/Item'))
    await waitFor(() => expect(getByTestId('TokenApprovals/Revoke')).toBeEnabled())
    await act(async () => {
      fireEvent.press(getByTestId('TokenApprovals/Revoke'))
    })
    expect(!!queryByTestId('TokenApprovals/RevokeError')).toBe(showsError)
    expect(fetchApprovals).toHaveBeenCalledTimes(1)
  })
})
