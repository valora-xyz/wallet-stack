import { expectSaga } from 'redux-saga-test-plan'
import * as matchers from 'redux-saga-test-plan/matchers'
import {
  acceptTerms,
  cancelCreateOrRestoreAccount,
  chooseRestoreAccount,
  setBackupCompleted,
  setPincodeSuccess,
} from 'src/account/actions'
import { devAccountSetupSaga } from 'src/account/devAccountSetup'
import { PincodeType } from 'src/account/reducer'
import { initializeAccountSaga } from 'src/account/saga'
import { showMessage } from 'src/alert/actions'
import { getAppConfig } from 'src/appConfig'
import { storeMnemonic } from 'src/backup/utils'
import { Screens } from 'src/navigator/Screens'
import { onboardingCompleted, updateLastOnboardingScreen } from 'src/onboarding/actions'
import { removeAccountLocally, retrieveSignedMessage } from 'src/pincode/authentication'
import { patchUpdateStatsigUser } from 'src/statsig'
import { getKeychainAccounts } from 'src/web3/contracts'
import { assignAccountFromPrivateKey } from 'src/web3/saga'
import { createMockStore } from 'test/utils'

jest.mock('src/appConfig')
jest.mock('src/statsig')

const mnemonic = 'science skull clay erase trap modify sentence skirt junk code era cup'
// Account derived from the mnemonic above
const account = '0xFdCd75D10fcfCd12537C7CE976086AE6C12eBcEC'
const pin = '246802'

const mockKeychainAccounts = {
  getAccounts: jest.fn(() => [] as string[]),
  clearLoadedAccounts: jest.fn(),
}

function setConfig(devAccount?: { mnemonic?: string; pin?: string }) {
  jest.mocked(getAppConfig).mockReturnValue({
    registryName: 'test',
    displayName: 'test',
    deepLinkUrlScheme: 'test',
    experimental: { devAccount },
  } as ReturnType<typeof getAppConfig>)
}

function freshState() {
  return createMockStore({
    web3: { account: null },
    account: { onboardingCompleted: false },
  }).getState()
}

const providers = [
  [matchers.call.fn(getKeychainAccounts), mockKeychainAccounts],
  [matchers.call.fn(removeAccountLocally), undefined],
  [matchers.call.fn(assignAccountFromPrivateKey), account],
  [matchers.call.fn(storeMnemonic), undefined],
  [matchers.call.fn(initializeAccountSaga), undefined],
  [matchers.call.fn(retrieveSignedMessage), 'signed'],
  [matchers.call.fn(patchUpdateStatsigUser), undefined],
] as const

describe(devAccountSetupSaga, () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockKeychainAccounts.getAccounts.mockReturnValue([])
  })

  it('does nothing when no dev account is configured', async () => {
    setConfig(undefined)
    await expectSaga(devAccountSetupSaga)
      .withState(freshState())
      .not.call.fn(assignAccountFromPrivateKey)
      .run()
  })

  it('creates the account and completes onboarding', async () => {
    setConfig({ mnemonic: ` ${mnemonic} `, pin })
    await expectSaga(devAccountSetupSaga)
      .withState(freshState())
      .provide(providers as any)
      .put(chooseRestoreAccount())
      .put(acceptTerms())
      .put(setPincodeSuccess(PincodeType.CustomPin))
      .call(storeMnemonic, mnemonic, account)
      .put(setBackupCompleted())
      .call(initializeAccountSaga)
      .put(onboardingCompleted())
      .put(updateLastOnboardingScreen(Screens.OnboardingSuccessScreen))
      .put(showMessage('Dev account loaded (0xFdCd...BcEC)'))
      .run()
  })

  it('clears stale keychain accounts first', async () => {
    setConfig({ mnemonic, pin })
    mockKeychainAccounts.getAccounts.mockReturnValue(['0xstale'])
    await expectSaga(devAccountSetupSaga)
      .withState(freshState())
      .provide(providers as any)
      .call(removeAccountLocally, '0xstale')
      .put(onboardingCompleted())
      .run()
    expect(mockKeychainAccounts.clearLoadedAccounts).toHaveBeenCalled()
  })

  it('skips an invalid PIN', async () => {
    setConfig({ mnemonic, pin: '123456' })
    await expectSaga(devAccountSetupSaga)
      .withState(freshState())
      .not.put(chooseRestoreAccount())
      .run()
  })

  it('rolls back when account initialization fails', async () => {
    setConfig({ mnemonic, pin })
    await expectSaga(devAccountSetupSaga)
      .withState(freshState())
      .provide([[matchers.call.fn(retrieveSignedMessage), null], ...providers] as any)
      .put(cancelCreateOrRestoreAccount())
      .not.put(onboardingCompleted())
      .run()
  })

  it('keeps an existing account and warns when the mnemonic differs', async () => {
    setConfig({ mnemonic, pin })
    await expectSaga(devAccountSetupSaga)
      .withState(createMockStore({ web3: { account: '0x1234567890abcdef' } }).getState())
      .put(
        showMessage(
          'Warning: dev account (0xFdCd...BcEC) differs from active account (0x1234...cdef)'
        )
      )
      .not.put(chooseRestoreAccount())
      .run()
  })
})
