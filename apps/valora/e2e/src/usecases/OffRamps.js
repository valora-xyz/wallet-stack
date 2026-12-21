import { navigateToHome } from '../utils/navigation'
import { launchApp } from '../utils/retries'
import { isElementVisible, scrollUntilVisible, waitForElementById } from '../utils/utils'

export default offRamps = () => {
  beforeAll(async () => {
    await launchApp()
  })
  beforeEach(async () => {
    await navigateToHome()
    await waitForElementById('HomeActionsCarousel')
    await scrollUntilVisible('HomeActionsCarousel', 'HomeAction-Withdraw', {
      direction: 'right',
      step: 200,
    })
    await waitForElementById('HomeAction-Withdraw')
    await element(by.id('HomeAction-Withdraw')).tap()
  })

  describe('When on Withdraw & Spend', () => {
    it('Then should have support link', async () => {
      // The content usually fits the screen. On iOS, scrollTo('bottom') on a view that
      // cannot scroll can leave the Detox action waiting forever, so scroll a fixed
      // distance and only when the link is not visible yet
      await waitForElementById('FiatExchange/scrollView')
      if (!(await isElementVisible('otherFundingOptions'))) {
        await element(by.id('FiatExchange/scrollView')).scroll(400, 'down')
      }
      await waitForElementById('otherFundingOptions')
    })

    it('Then should display total balance', async () => {
      await waitForElementById('ViewBalances', { tap: true })
      await waitForElementById('AssetsTokenBalance')
    })
  })

  describe('When Spend selected', () => {
    beforeEach(async () => {
      await waitForElementById('spend')
      await element(by.id('spend')).tap()
    })

    it('Then should be able to spend cUSD', async () => {
      await waitForElementById('cUSDSymbol')
      await element(by.id(`cUSDSymbol`)).tap()

      await waitForElementById('RNWebView')
      await expect(element(by.text('Bidali'))).toBeVisible()
    })

    it('Then should be able to spend cEUR', async () => {
      await waitForElementById('cEURSymbol')
      await element(by.id('cEURSymbol')).tap()

      await waitForElementById('RNWebView')
      await expect(element(by.text('Bidali'))).toBeVisible()
    })
  })

  describe('When Withdraw Selected', () => {
    beforeEach(async () => {
      await waitForElementById('cashOut')
      await element(by.id('cashOut')).tap()
    })

    // Verify that some exchanges are displayed not the exact total as this could change
    // Maybe use total in the future
    it.each`
      token     | exchanges
      ${'cUSD'} | ${{ total: 5, minExpected: 1 }}
      ${'cEUR'} | ${{ total: 2, minExpected: 1 }}
      ${'CELO'} | ${{ total: 19, minExpected: 5 }}
    `(
      'Then should display at least $exchanges.minExpected $token exchange(s)',
      async ({ token, exchanges }) => {
        await waitForElementById(`${token}Symbol`)
        await element(by.id(`${token}Symbol`)).tap()

        await waitForElementById('FiatExchangeInput')
        await element(by.id('FiatExchangeInput')).replaceText('2')
        if (device.getPlatform() === 'android') {
          await element(by.id('FiatExchangeInput')).typeText('\n')
        }
        await element(by.id('FiatExchangeNextButton')).tap()
        await expect(element(by.text('Select Withdraw Method'))).toBeVisible()
        await waitForElementById('Exchanges')
        await element(by.id('Exchanges')).tap()
        await waitForElementById('SendBar')
        // Exchanges start at index 0
        await waitForElementById(`provider-${exchanges.minExpected - 1}`)
      }
    )

    it('Then Send To Address', async () => {
      // Between 0.001 and 0.1: a zero amount keeps the Next button disabled
      const randomAmount = `${(0.001 + Math.random() * 0.099).toFixed(3)}`
      await waitForElementById('CELOSymbol')
      await element(by.id(`CELOSymbol`)).tap()

      await waitForElementById('FiatExchangeInput')
      await element(by.id('FiatExchangeInput')).replaceText(`${randomAmount}`)
      if (device.getPlatform() === 'android') {
        await element(by.id('FiatExchangeInput')).typeText('\n')
      }
      await element(by.id('FiatExchangeNextButton')).tap()
      await waitForElementById('Exchanges')
      await element(by.id('Exchanges')).tap()
      await element(by.id('SendBar')).tap()
      await waitFor(element(by.id('SendSelectRecipientSearchInput')))
        .toBeVisible()
        .withTimeout(10 * 1000)
      // Send e2e test should cover the rest of this flow
    })
  })
}
