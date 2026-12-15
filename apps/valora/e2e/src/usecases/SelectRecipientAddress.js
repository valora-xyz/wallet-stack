import {
  WALLET_MULTIPLE_VERIFIED_ADDRESS,
  WALLET_MULTIPLE_VERIFIED_PHONE_NUMBER,
} from '../utils/consts'
import { getSender } from '../utils/senders'
import { enterPinUiIfNecessary, quickOnboarding, waitForElementById } from '../utils/utils'

const AMOUNT_TO_SEND = '0.01'

export default SelectRecipientAddress = () => {
  describe('Select recipient address flow with phone number lookup', () => {
    beforeAll(async () => {
      // The daily funding job keeps cUSD in the sending wallet. A funding transaction here would
      // send from a wallet that a spec in another group uses at the same time.
      // The earlier spec of this group (DeepLinkSend, and on Android also Send) restores the same
      // wallet, so the app is kept. Its sends add recents that a search for this phone number
      // does not match, so the phone number lookup result is still the only RecipientItem.
      await quickOnboarding({ mnemonic: getSender('SelectRecipientAddress').mnemonic })
    })

    it('Send cUSD to phone number with multiple mappings', async () => {
      await waitForElementById('HomeAction-Send', { timeout: 30_000, tap: true })
      await waitForElementById('SendSelectRecipientSearchInput', {
        timeout: 3000,
        tap: true,
      })
      await element(by.id('SendSelectRecipientSearchInput')).replaceText(
        WALLET_MULTIPLE_VERIFIED_PHONE_NUMBER
      )
      await element(by.id('RecipientItem')).tap()

      // Pick the target address from the verified address picker.
      await waitForElementById(
        `SelectRecipientAddress/Row/${WALLET_MULTIPLE_VERIFIED_ADDRESS.toLowerCase()}`,
        { timeout: 30_000, tap: true }
      )

      // Select the currency
      await waitForElementById('SendEnterAmount/TokenSelect', {
        timeout: 30_000,
        tap: true,
      })
      await waitForElementById('cUSDSymbol', { timeout: 30_000, tap: true })

      // Enter the amount and review
      await element(by.id('SendEnterAmount/TokenAmountInput')).tap()
      await element(by.id('SendEnterAmount/TokenAmountInput')).replaceText(AMOUNT_TO_SEND)
      await element(by.id('SendEnterAmount/TokenAmountInput')).tapReturnKey()
      await element(by.id('SendEnterAmount/ReviewButton')).tap()

      // Confirm and input PIN if necessary.
      await element(by.id('ConfirmButton')).tap()
      await enterPinUiIfNecessary()

      // Return to home screen.
      await waitForElementById('HomeAction-Send', { timeout: 30_000 })
    })
  })
}
