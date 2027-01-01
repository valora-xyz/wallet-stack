import {
  acceptTerms,
  cancelCreateOrRestoreAccount,
  chooseRestoreAccount,
  setBackupCompleted,
  setPincodeSuccess,
} from 'src/account/actions'
import { PincodeType } from 'src/account/reducer'
import { initializeAccountSaga } from 'src/account/saga'
import { showMessage } from 'src/alert/actions'
import { getAppConfig } from 'src/appConfig'
import {
  clearStoredMnemonic,
  generateKeysFromMnemonic,
  isValidBackupPhrase,
  storeMnemonic,
} from 'src/backup/utils'
import { Screens } from 'src/navigator/Screens'
import { onboardingCompleted, updateLastOnboardingScreen } from 'src/onboarding/actions'
import {
  DEFAULT_CACHE_ACCOUNT,
  isPinValid,
  removeAccountLocally,
  retrieveSignedMessage,
} from 'src/pincode/authentication'
import { clearPasswordCaches, setCachedPin } from 'src/pincode/PasswordCache'
import { RootState } from 'src/redux/reducers'
import { patchUpdateStatsigUser } from 'src/statsig'
import Logger from 'src/utils/Logger'
import { normalizeMnemonic, validateMnemonic } from 'src/utils/account'
import { getKeychainAccounts } from 'src/web3/contracts'
import { clearStoredAccounts } from 'src/web3/KeychainAccounts'
import { assignAccountFromPrivateKey } from 'src/web3/saga'
import { walletAddressSelector } from 'src/web3/selectors'
import { call, put, select } from 'typed-redux-saga'

const TAG = 'account/devAccountSetup'

function shortAddress(address: string) {
  return `${address.slice(0, 6)}...${address.slice(-4)}`
}

function parseMnemonic(mnemonic: string | undefined) {
  if (!mnemonic) {
    return undefined
  }
  const normalized = normalizeMnemonic(mnemonic)
  return isValidBackupPhrase(normalized) && validateMnemonic(normalized) ? normalized : undefined
}

/**
 * Dev-only: creates the account from `experimental.devAccount` in the app config, skipping the
 * Welcome onboarding flow. Runs from rootSaga before the app renders. Does nothing outside
 * `__DEV__`, when the option is not set, or when an account already exists.
 */
export function* devAccountSetupSaga() {
  const { mnemonic: rawMnemonic, pin: rawPin } = getAppConfig().experimental?.devAccount ?? {}
  if (!__DEV__ || (!rawMnemonic && !rawPin)) {
    return
  }

  const mnemonic = parseMnemonic(rawMnemonic)
  if (rawMnemonic && !mnemonic) {
    Logger.warn(TAG, 'Dev mnemonic is not a valid 12- or 24-word BIP-39 mnemonic')
  }

  const existingAddress = yield* select(walletAddressSelector)
  const isOnboarded = yield* select((state: RootState) => state.account.onboardingCompleted)
  if (existingAddress || isOnboarded) {
    if (existingAddress && mnemonic) {
      const { address } = yield* call(generateKeysFromMnemonic, mnemonic)
      if (address.toLowerCase() !== existingAddress.toLowerCase()) {
        Logger.warn(
          TAG,
          `Dev mnemonic (${address}) differs from active account (${existingAddress}); keeping existing account`
        )
        yield* put(
          showMessage(
            `Warning: dev account (${shortAddress(address)}) differs from active account (${shortAddress(existingAddress)})`
          )
        )
      }
    }
    Logger.debug(TAG, 'Account already set up, skipping dev account setup')
    return
  }

  const pin = rawPin?.trim()
  if (!mnemonic || !pin || !isPinValid(pin)) {
    Logger.warn(TAG, 'Dev account setup needs a valid mnemonic and a valid 6-digit PIN, skipping')
    return
  }

  try {
    Logger.info(TAG, 'Running dev account setup')

    // On iOS, keychain entries survive app deletion while the redux store is fresh.
    // Clear them so checkAccountExistenceSaga doesn't send us to StoreWipeRecoveryScreen.
    const keychainAccounts = yield* call(getKeychainAccounts)
    const staleAccounts = keychainAccounts.getAccounts()
    if (staleAccounts.length > 0) {
      Logger.info(TAG, 'Clearing stale keychain accounts')
      for (const account of staleAccounts) {
        yield* call(removeAccountLocally, account)
      }
      yield* call(clearStoredMnemonic)
      yield* call(clearStoredAccounts)
      keychainAccounts.clearLoadedAccounts()
    }

    // Mirror the Welcome -> RegulatoryTerms -> PincodeSet -> ImportWallet flow
    yield* put(chooseRestoreAccount())
    yield* put(acceptTerms())
    yield* put(setPincodeSuccess(PincodeType.CustomPin))
    setCachedPin(DEFAULT_CACHE_ACCOUNT, pin)

    const { privateKey } = yield* call(generateKeysFromMnemonic, mnemonic)
    if (!privateKey) {
      throw new Error('Failed to derive private key from dev mnemonic')
    }
    const account = yield* call(assignAccountFromPrivateKey, privateKey, mnemonic)
    if (!account) {
      throw new Error('Failed to assign account from private key')
    }
    yield* call(storeMnemonic, mnemonic, account)
    yield* put(setBackupCompleted())

    yield* call(initializeAccountSaga)
    // initializeAccountSaga catches its own errors; check it stored the signed message
    if (!(yield* call(retrieveSignedMessage))) {
      throw new Error('Account initialization did not complete (missing signed message)')
    }

    yield* put(onboardingCompleted())
    yield* put(updateLastOnboardingScreen(Screens.OnboardingSuccessScreen))
    yield* call(patchUpdateStatsigUser)

    Logger.info(TAG, `Dev account set up for ${account}`)
    yield* put(showMessage(`Dev account loaded (${shortAddress(account)})`))
  } catch (error) {
    Logger.error(TAG, 'Dev account setup failed', error)
    clearPasswordCaches()
    yield* put(cancelCreateOrRestoreAccount())
  }
}
