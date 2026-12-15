import jestExpect from 'expect'
import {
  DEFAULT_RECIPIENT_ADDRESS,
  WALLET_SINGLE_VERIFIED_ADDRESS,
  WALLET_SINGLE_VERIFIED_PHONE_NUMBER,
  WALLET_SINGLE_VERIFIED_PHONE_NUMBER_DISPLAY,
} from '../utils/consts'
import { navigateToHome } from '../utils/navigation'
import { launchApp } from '../utils/retries'
import { getSender } from '../utils/senders'
import {
  enterPinUiIfNecessary,
  getDisplayAddress,
  isElementVisible,
  quickOnboarding,
  waitForElementById,
} from '../utils/utils'

export default Send = () => {
  const recipientAddressDisplay = getDisplayAddress(DEFAULT_RECIPIENT_ADDRESS)
  let sender
  beforeAll(async () => {
    sender = getSender('Send')
    // Start from a new install: the tests expect no recent recipients. An earlier spec in the
    // same group can send to the same address with a display name (DeepLinkSend sends to it as
    // "TestFaucet"), and the search then shows that name instead of the address.
    await launchApp({ delete: true })
    await quickOnboarding({ mnemonic: sender.mnemonic })
  })

  describe('When multi-token send flow to address', () => {
    beforeAll(async () => {
      await navigateToHome()
    })

    it('Then should navigate to send search input from home action', async () => {
      await waitForElementById('HomeAction-Send', { timeout: 30_000, tap: true })
      await waitForElementById('SendSelectRecipientSearchInput', { timeout: 30_000 })
    })

    it('Then should be able to enter an address', async () => {
      await waitForElementById('SendSelectRecipientSearchInput', {
        timeout: 30_000,
        tap: true,
      })
      await element(by.id('SendSelectRecipientSearchInput')).replaceText(DEFAULT_RECIPIENT_ADDRESS)
      await element(by.id('SendSelectRecipientSearchInput')).tapReturnKey()
      await expect(element(by.text(recipientAddressDisplay)).atIndex(0)).toBeVisible()
    })

    it('Then tapping a recipient should navigate to Send Enter Amount screen', async () => {
      await element(by.text(recipientAddressDisplay)).atIndex(0).tap()
      await waitForElementById('SendEnterAmount/TokenAmountInput', { timeout: 30_000 })
    })

    it('Then should be able to change token', async () => {
      await element(by.id('SendEnterAmount/TokenSelect')).tap()
      await element(by.id('CELOSymbol')).tap()
      await expect(element(by.text('CELO on Celo')).atIndex(0)).toBeVisible()
      await element(by.id('SendEnterAmount/TokenSelect')).tap()
      await element(by.id('cUSDSymbol')).tap()
      await expect(element(by.text('cUSD on Celo')).atIndex(0)).toBeVisible()
      await element(by.id('SendEnterAmount/TokenSelect')).tap()
      await element(by.id('cEURSymbol')).tap()
      await expect(element(by.text('cEUR on Celo')).atIndex(0)).toBeVisible()
    })

    it('Then should be able to enter amount and navigate to review screen', async () => {
      await waitForElementById('SendEnterAmount/TokenAmountInput', {
        timeout: 30_000,
        tap: true,
      })
      await element(by.id('SendEnterAmount/TokenAmountInput')).replaceText('0.02')
      await element(by.id('SendEnterAmount/TokenAmountInput')).tapReturnKey()
      await waitForElementById('SendEnterAmount/ReviewButton', {
        timeout: 30_000,
        tap: true,
      })
      await isElementVisible('ConfirmButton')
    })

    it('Then should display correct recipient', async () => {
      await expect(element(by.text(DEFAULT_RECIPIENT_ADDRESS))).toBeVisible()
    })

    it('Then should be able to edit amount', async () => {
      await element(by.id('BackChevron')).tap()
      await isElementVisible('SendEnterAmount/ReviewButton')
      await element(by.id('SendEnterAmount/TokenAmountInput')).tap()
      await waitForElementById('SendEnterAmount/TokenAmountInput', {
        timeout: 30_000,
        tap: true,
      })

      /**
       * This tests proper formatting of big amount. This has to be tested with "typeText" due to
       * formatting having a delay. This occured in an issue when testing with "replaceText" works
       * as intended (cause that's basically the same as pasting) and it formatted properly while
       * typing in digits one-by-one revealed the issue.
       */
      await element(by.id('SendEnterAmount/TokenAmountInput')).replaceText('')
      await element(by.id('SendEnterAmount/TokenAmountInput')).typeText('1000000.123456')
      const input = await element(by.id('SendEnterAmount/TokenAmountInput')).getAttributes()
      jestExpect(input.text).toBe('1,000,000.123456')

      await element(by.id('SendEnterAmount/TokenAmountInput')).replaceText('0.01')
      await element(by.id('SendEnterAmount/TokenAmountInput')).tapReturnKey()
      await waitForElementById('SendEnterAmount/ReviewButton', {
        timeout: 30_000,
        tap: true,
      })
      let amount = await element(by.id('SendConfirmationToken/PrimaryValue')).getAttributes()
      jestExpect(amount.text).toEqual('0.01 cEUR')
    })

    it('Then should be able to send', async () => {
      await waitForElementById('ConfirmButton', { timeout: 30_000, tap: true })
      await enterPinUiIfNecessary()
      await expect(element(by.text('Transaction failed, please retry'))).not.toBeVisible()
      await waitForElementById('HomeAction-Send', { timeout: 30_000 })
    })
  })

  describe('When multi-token send flow to invite', () => {
    beforeAll(async () => {
      await navigateToHome()
    })

    it('Then should auto-navigate to the invite screen for an unverified phone number', async () => {
      await waitForElementById('HomeAction-Send', { timeout: 30_000, tap: true })
      await waitForElementById('SendSelectRecipientSearchInput', {
        timeout: 30_000,
        tap: true,
      })
      await element(by.id('SendSelectRecipientSearchInput')).replaceText('3605551234') // Fake phone cannot be verified
      await element(by.id('SendSelectRecipientSearchInput')).tapReturnKey()
      await element(by.text('(360) 555-1234')).tap()
      await waitForElementById('SendInvite/ShareButton', { timeout: 30_000 })
    })
  })

  describe('When multi-token send flow to recent recipient', () => {
    beforeAll(async () => {
      await navigateToHome()
    })

    it('Then should navigate to send search input from home action', async () => {
      await waitForElementById('HomeAction-Send', { timeout: 30_000, tap: true })
      await waitFor(element(by.text(recipientAddressDisplay)))
        .toBeVisible()
        .withTimeout(10_000)
    })

    it('Then should be able to click on recent recipient', async () => {
      await element(by.text(recipientAddressDisplay)).atIndex(0).tap()
      await waitForElementById('SendEnterAmount/TokenAmountInput', { timeout: 30_000 })
    })

    it('Then should be able to choose token', async () => {
      await element(by.id('SendEnterAmount/TokenSelect')).tap()
      await element(by.id('cEURSymbol')).tap()
      await expect(element(by.text('cEUR on Celo')).atIndex(0)).toBeVisible()
    })

    it('Then should be able to enter amount and navigate to review screen', async () => {
      await waitForElementById('SendEnterAmount/TokenAmountInput', {
        timeout: 30_000,
        tap: true,
      })
      await element(by.id('SendEnterAmount/TokenAmountInput')).replaceText('0.01')
      await element(by.id('SendEnterAmount/TokenAmountInput')).tapReturnKey()
      await waitForElementById('SendEnterAmount/ReviewButton', {
        timeout: 30_000,
        tap: true,
      })
      await isElementVisible('ConfirmButton')
    })

    it('Then should display correct recipient', async () => {
      await expect(element(by.text(DEFAULT_RECIPIENT_ADDRESS))).toBeVisible()
    })

    it('Then should be able to send', async () => {
      await element(by.id('ConfirmButton')).tap()
      await enterPinUiIfNecessary()
      await expect(element(by.text('Transaction failed, please retry'))).not.toBeVisible()
      await waitForElementById('HomeAction-Send', { timeout: 30_000 })
    })
  })

  // The identity service also returns SocialConnect (MiniPay) mappings, and this number has a
  // MiniPay wallet besides the Valora one, so the app asks which wallet to send to.
  // The earlier sends add only address recipients to the recents, and a search for this phone
  // number matches none of them, so this flow needs no fresh install.
  describe('When multi-token send flow to phone number with a Valora and a MiniPay address', () => {
    beforeAll(async () => {
      await navigateToHome()
    })

    it('Then should navigate to send search input from home action', async () => {
      await waitForElementById('HomeAction-Send', { timeout: 30_000, tap: true })
      await waitForElementById('SendSelectRecipientSearchInput', { timeout: 30_000 })
    })

    it('Then should be able to enter a phone number', async () => {
      await waitForElementById('SendSelectRecipientSearchInput', {
        timeout: 30_000,
        tap: true,
      })
      await element(by.id('SendSelectRecipientSearchInput')).typeText(
        WALLET_SINGLE_VERIFIED_PHONE_NUMBER
      )
      await element(by.id('SendSelectRecipientSearchInput')).tapReturnKey()
      await isElementVisible('RecipientItem', 0)
    })

    it('Then tapping a recipient and its Valora address should navigate to Send Enter Amount screen', async () => {
      await element(by.id('RecipientItem')).atIndex(0).tap()
      await waitForElementById(`SelectRecipientAddress/Row/${WALLET_SINGLE_VERIFIED_ADDRESS}`, {
        timeout: 30_000,
        tap: true,
      })
      await waitForElementById('SendEnterAmount/TokenAmountInput', { timeout: 30_000 })
    })

    it('Then should be able to select token', async () => {
      await element(by.id('SendEnterAmount/TokenSelect')).tap()
      await element(by.id('cUSDSymbol')).tap()
      await expect(element(by.text('cUSD on Celo')).atIndex(0)).toBeVisible()
    })

    it('Then should be able to enter amount and navigate to review screen', async () => {
      await waitForElementById('SendEnterAmount/TokenAmountInput', {
        timeout: 30_000,
        tap: true,
      })
      await element(by.id('SendEnterAmount/TokenAmountInput')).replaceText('0.01')
      await element(by.id('SendEnterAmount/TokenAmountInput')).tapReturnKey()
      await waitForElementById('SendEnterAmount/ReviewButton', {
        timeout: 30_000,
        tap: true,
      })
      await isElementVisible('ConfirmButton')
    })

    it('Then should display correct recipient', async () => {
      await expect(element(by.text(WALLET_SINGLE_VERIFIED_PHONE_NUMBER_DISPLAY))).toBeVisible()
    })

    it('Then should be able to send', async () => {
      await element(by.id('ConfirmButton')).tap()
      await enterPinUiIfNecessary()
      await expect(element(by.text('Transaction failed, please retry'))).not.toBeVisible()
      await waitForElementById('HomeAction-Send', { timeout: 30_000 })
    })
  })
}
