import { FetchMock } from 'jest-fetch-mock/types'
import { expectSaga } from 'redux-saga-test-plan'
import * as matchers from 'redux-saga-test-plan/matchers'
import { call, delay, select } from 'redux-saga/effects'
import { setBackupCompleted } from 'src/account/actions'
import { initializeAccountSaga } from 'src/account/saga'
import { recoveringFromStoreWipeSelector } from 'src/account/selectors'
import { showError } from 'src/alert/actions'
import { ErrorMessages } from 'src/app/ErrorMessages'
import { phoneNumberVerifiedSelector } from 'src/app/selectors'
import { storeMnemonic } from 'src/backup/utils'
import { currentLanguageSelector } from 'src/i18n/selectors'
import {
  importBackupPhrase,
  importBackupPhraseFailure,
  importBackupPhraseSuccess,
} from 'src/import/actions'
import { MNEMONIC_AUTOCORRECT_TIMEOUT, importBackupPhraseSaga } from 'src/import/saga'
import { navigate } from 'src/navigator/NavigationService'
import { Screens } from 'src/navigator/Screens'
import { goToNextOnboardingScreen, onboardingPropsSelector } from 'src/onboarding/steps'
import { fetchTokenBalancesForAddressWithRetry } from 'src/tokens/saga'
import { assignAccountFromPrivateKey } from 'src/web3/saga'
import { mockOnboardingProps } from 'test/values'

jest.mock('src/onboarding/steps')

const mockFetch = fetch as FetchMock

const mockPhraseValid =
  'oil please secret math suffer mesh retreat prosper quit traffic special creek educate rate weasel wide swing crystal day swim frost oxygen course expire'
// Same phrase as above, but with the last word replaced with a different BIP-39 word.
const mockPhraseInvalidChecksum =
  'oil please secret math suffer mesh retreat prosper quit traffic special creek educate rate weasel wide swing crystal day swim frost oxygen course tent'
// Same phrase as above, but with several words altered to invalid words.
const mockPhraseInvalidWords =
  'oil please secret math surfer mesh retreat prosper quit traffic spectical creek educate rate weasel wade swig crystal day swim frosty oxygen course expire'
const mockValidSpanishPhrase =
  'tajo fiera asunto tono aroma palma toro caos lobo espada número rato hacha largo pedir cemento urbe tejado volcán mimo grueso juvenil pueblo desvío'
// Account derived from the English mnemonic above.
const mockAccount = '0xb43FBBBF76973b64e0980f5f4781d7cE9A7DBDDb'

const mockPhraseValidShort = 'science skull clay erase trap modify sentence skirt junk code era cup'
// Same phrase as above, but with the last word replaced with a different BIP-39 word.
const mockPhraseInvalidChecksumShort =
  'science skull clay erase trap modify sentence skirt junk code era tent'
// Same phrase as above, but with several words altered to invalid words.
const mockPhraseInvalidWordsShort =
  'science skull clay erase trap modify sentence shirt junk code era cap'
// Account derived from the English mnemonic above.
const mockAccountShortPhrase = '0xFdCd75D10fcfCd12537C7CE976086AE6C12eBcEC'

describe('Import wallet saga', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })
  const expectSuccessfulSagaWithPhrase = async (phrase: string) => {
    await expectSaga(importBackupPhraseSaga, importBackupPhrase(phrase, false))
      .provide([
        [
          matchers.call.fn(fetchTokenBalancesForAddressWithRetry),
          [{ tokenAddress: '0xabc', balance: '10' }],
        ],
        [matchers.call.fn(assignAccountFromPrivateKey), mockAccount],
        [call(storeMnemonic, phrase, mockAccount), true],
        [call(initializeAccountSaga), undefined],
        [select(recoveringFromStoreWipeSelector), false],
        [select(onboardingPropsSelector), mockOnboardingProps],
        [
          call(goToNextOnboardingScreen, {
            firstScreenInCurrentStep: Screens.ImportWallet,
            onboardingProps: mockOnboardingProps,
          }),
          undefined,
        ],
      ])
      .put(setBackupCompleted())
      .put(importBackupPhraseSuccess())
      .run()
  }

  it('imports a valid phrase', async () => {
    await expectSuccessfulSagaWithPhrase(mockPhraseValid)
  })

  it('imports a valid 12 word phrase', async () => {
    await expectSuccessfulSagaWithPhrase(mockPhraseValidShort)
  })

  it('imports a valid spanish phrase', async () => {
    await expectSuccessfulSagaWithPhrase(mockValidSpanishPhrase)
  })

  it.each`
    wordCount | phrase
    ${'12'}   | ${mockPhraseInvalidChecksumShort}
    ${'24'}   | ${mockPhraseInvalidChecksum}
  `('fails for a $wordCount word phrase invalid checksum', async ({ phrase }) => {
    await expectSaga(importBackupPhraseSaga, importBackupPhrase(phrase, false))
      .provide([
        [select(currentLanguageSelector), 'english'],
        [call(fetchTokenBalancesForAddressWithRetry, mockAccount), []],
        [delay(MNEMONIC_AUTOCORRECT_TIMEOUT), true],
      ])
      .put(showError(ErrorMessages.INVALID_BACKUP_PHRASE))
      .put(importBackupPhraseFailure())
      .run()
  })

  it.each`
    wordCount | walletAddress             | phrase
    ${'12'}   | ${mockAccountShortPhrase} | ${mockPhraseInvalidWordsShort}
    ${'24'}   | ${mockAccount}            | ${mockPhraseInvalidWords}
  `(
    'imports a $wordCount word phrase with invalid words after autocorrection',
    async ({ phrase, walletAddress }) => {
      await expectSaga(importBackupPhraseSaga, importBackupPhrase(phrase, false))
        .provide([
          [select(currentLanguageSelector), 'english'],
          // Respond only to the true correct address with a positive balance.
          [
            call(fetchTokenBalancesForAddressWithRetry, walletAddress),
            [{ tokenAddress: '0xabc', balance: '10' }],
          ],
          [matchers.call.fn(fetchTokenBalancesForAddressWithRetry), []],
          [matchers.call.fn(assignAccountFromPrivateKey), walletAddress],
          [call(storeMnemonic, mockPhraseValid, walletAddress), true],
          [select(recoveringFromStoreWipeSelector), false],
          [call(initializeAccountSaga), undefined],
          [select(phoneNumberVerifiedSelector), false],
        ])
        .put(setBackupCompleted())
        .put(importBackupPhraseSuccess())
        .run()
    }
  )

  it('rejects a phrase with invalid words after failed autocorrection', async () => {
    await expectSaga(importBackupPhraseSaga, importBackupPhrase(mockPhraseInvalidWords, false))
      .provide([
        [select(currentLanguageSelector), 'english'],
        [matchers.call.fn(fetchTokenBalancesForAddressWithRetry), []],
        [delay(MNEMONIC_AUTOCORRECT_TIMEOUT), true],
      ])
      .put(
        showError(ErrorMessages.INVALID_WORDS_IN_BACKUP_PHRASE, null, {
          invalidWords: 'surfer, spectical, wade, swig, frosty',
        })
      )
      .put(importBackupPhraseFailure())
      .run()
  })

  it('asks the user to confirm import of an empty phrase', async () => {
    await expectSaga(importBackupPhraseSaga, importBackupPhrase(mockPhraseValid, false))
      .provide([
        [select(currentLanguageSelector), 'english'],
        [matchers.call.fn(fetchTokenBalancesForAddressWithRetry), []],
      ])
      .run()

    // Expect that the user be redirected back to the import wallet screen.
    expect(navigate).toHaveBeenCalledWith(Screens.ImportWallet, {
      clean: false,
      showZeroBalanceModal: true,
    })
  })
  describe('balance check', () => {
    let delays: number[] = []
    // Skips the retry delays and records them
    const provideDelay = ({ fn, args }: { fn: any; args: any[] }, next: any) => {
      if (fn.name === 'delayP') {
        delays.push(args[0])
        return null
      }
      return next()
    }

    beforeEach(() => {
      mockFetch.resetMocks()
      delays = []
    })

    it('retries a network error and then imports the phrase', async () => {
      mockFetch
        .mockRejectOnce(new TypeError('Network request failed'))
        .mockResponseOnce(JSON.stringify([{ tokenId: 'celo-mainnet:native', balance: '10' }]))

      await expectSaga(importBackupPhraseSaga, importBackupPhrase(mockPhraseValid, false))
        .provide([
          [matchers.call.fn(assignAccountFromPrivateKey), mockAccount],
          [call(storeMnemonic, mockPhraseValid, mockAccount), true],
          [call(initializeAccountSaga), undefined],
          [select(recoveringFromStoreWipeSelector), false],
          [select(onboardingPropsSelector), mockOnboardingProps],
          [matchers.call.fn(goToNextOnboardingScreen), undefined],
          { call: provideDelay },
        ])
        .put(importBackupPhraseSuccess())
        .not.put(showError(ErrorMessages.IMPORT_BACKUP_FAILED))
        .run()

      expect(mockFetch).toHaveBeenCalledTimes(2)
      expect(delays).toEqual([1000])
    })

    it('fails the import after repeated network errors', async () => {
      mockFetch.mockReject(new TypeError('Network request failed'))

      await expectSaga(importBackupPhraseSaga, importBackupPhrase(mockPhraseValid, false))
        .provide([[select(currentLanguageSelector), 'english'], { call: provideDelay }])
        .put(showError(ErrorMessages.IMPORT_BACKUP_FAILED))
        .put(importBackupPhraseFailure())
        .not.put(importBackupPhraseSuccess())
        .run()

      expect(mockFetch).toHaveBeenCalledTimes(3)
      expect(delays).toEqual([1000, 2000])
    })

    it('does not retry a client error', async () => {
      mockFetch.mockResponse(JSON.stringify({ message: 'Bad request' }), { status: 400 })

      await expectSaga(importBackupPhraseSaga, importBackupPhrase(mockPhraseValid, false))
        .provide([[select(currentLanguageSelector), 'english'], { call: provideDelay }])
        .put(showError(ErrorMessages.IMPORT_BACKUP_FAILED))
        .put(importBackupPhraseFailure())
        .run()

      expect(mockFetch).toHaveBeenCalledTimes(1)
      expect(delays).toEqual([])
    })
  })
})
