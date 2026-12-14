import { execFile } from 'child_process'
import jestExpect from 'expect'
import { promisify } from 'util'
import { E2E_TEST_FAUCET } from '../../scripts/consts'
import { navigateToHome } from '../utils/navigation'
import { launchApp, reloadReactNative } from '../utils/retries'
import { enterPinUiIfNecessary, waitForElementById } from '../utils/utils'

const deepLinks = {
  withoutAddress:
    'celo://wallet/pay?amount=0.01&currencyCode=USD&token=cUSD&displayName=TestFaucet',
}

// Helper functions
// Cold start: launchApp terminates the app first
const launchDeepLink = async ({ url }) => {
  await launchApp({ url })
}

const execFileAsync = promisify(execFile)
const simctl = (...args) => execFileAsync('xcrun', ['simctl', ...args])

// Local time as `log show --start` takes it. The simulator uses the clock and time zone of
// the host, and it has no `date` command.
const logTimestamp = (date) => {
  const pad = (n) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  )
}

// Resolves when the app has gone to the background, at or after `since`. Detox starts its
// "DetoxBackground" task in the app when the app goes to the background, and UIKit logs this
// at the default level, which the simulator log keeps (debug messages, like the ones from
// JavaScript, are not kept). Reads the simulator log, so it sends nothing to the app.
const waitForBackgroundInSimulatorLog = async (since, timeoutMs = 30_000) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const { stdout } = await simctl(
      'spawn',
      device.id,
      'log',
      'show',
      '--start',
      since,
      '--style',
      'compact',
      '--predicate',
      'process == "wallet" AND eventMessage CONTAINS "taskName: DetoxBackground"'
    )
    if (stdout.includes('taskName: DetoxBackground')) {
      return
    }
  }
  throw new Error(`The app did not go to the background within ${timeoutMs} ms`)
}

// Opens the URL in the running app after it was in the background, as when the user
// taps a link outside the app. Detox must not send a request to the app while it is in
// the background: in CI such requests often get no answer, and after ~30s iOS
// suspends the app and the Detox connection drops. So:
// 1. While the app is active, Detox queues the URL in the app. The app opens a queued
//    URL only when it becomes active again.
// 2. simctl brings Settings to the front, and the test waits until the simulator log
//    shows that the app went to the background.
// 3. launchApp without a URL brings the app back with simctl, which opens the queued
//    URL. Only then does Detox talk to the app again.
const launchDeepLinkFromBackground = async (url) => {
  await navigateToHome()
  await device.openURL({ url, delayPayload: true })
  const since = logTimestamp(new Date())
  await simctl('launch', device.id, 'com.apple.Preferences')
  try {
    await waitForBackgroundInSimulatorLog(since)
  } finally {
    // Also on an error, so that the next tests find the app in the front
    await device.launchApp({ newInstance: false })
  }
}
/**
 * Returns the crypto symbol from the SendAmount element
 * @returns {Promise<string>}
 */
const getCryptoSymbol = async () => {
  await waitForElementById('SendConfirmationToken/PrimaryValue')
  const sendAmountCryptoElement = await element(
    by.id('SendConfirmationToken/PrimaryValue')
  ).getAttributes()
  return sendAmountCryptoElement.label.split(' ').at(-1)
}

const openDeepLink = async (payUrl) => {
  // Back to the home screen, as a JS reload did, but faster
  await navigateToHome()
  await device.openURL({ url: payUrl })
}

export default HandleDeepLinkSend = () => {
  describe('When Launching Deeplink - App Closed', () => {
    it('Then should handle deeplink with all attributes', async () => {
      await launchDeepLink({
        url: `celo://wallet/pay?address=${E2E_TEST_FAUCET}&amount=0.01&currencyCode=USD&token=cUSD&displayName=TestFaucet`,
      })

      const cryptoSymbol = await getCryptoSymbol()
      jestExpect(cryptoSymbol).toBe('cUSD')

      // Fiat amount should match value passed in deeplink
      await waitFor(element(by.id('SendConfirmationToken/SecondaryValue')))
        .toHaveText('$0.01')
        .withTimeout(10 * 1000)

      await waitFor(element(by.id('SendConfirmationRecipient/PrimaryValue')))
        .toHaveText('TestFaucet')
        .withTimeout(10 * 1000)

      // Send Transaction
      await element(by.id('ConfirmButton')).tap()
      await enterPinUiIfNecessary()

      // Return to home screen.
      await waitFor(element(by.id('HomeAction-Send')))
        .toBeVisible()
        .withTimeout(30_000)
    })

    it('Then should handle deeplink without amount', async () => {
      await launchDeepLink({
        url: `celo://wallet/pay?address=${E2E_TEST_FAUCET}&currencyCode=USD&token=cUSD&displayName=TestFaucet`,
      })
      await waitForElementById('SendEnterAmount/TokenSelect')
      await expect(element(by.text('cUSD on Celo')).atIndex(0)).toBeVisible()
      await element(by.id('SendEnterAmount/TokenAmountInput')).replaceText('0.01')
      await element(by.id('SendEnterAmount/TokenAmountInput')).tapReturnKey()
      await waitForElementById('SendEnterAmount/ReviewButton', {
        timeout: 30_000,
        tap: true,
      })

      // Send Transaction
      await element(by.id('ConfirmButton')).tap()
      await enterPinUiIfNecessary()

      // Return to home screen.
      await waitFor(element(by.id('HomeAction-Send')))
        .toBeVisible()
        .withTimeout(30_000)
    })

    it('Then should error if no address provided', async () => {
      // TODO we should maybe throw an error to the user instead of silently failing
      await launchDeepLink({
        url: deepLinks.withoutAddress,
      })
      await expect(element(by.id('SendConfirmationToken/PrimaryValue'))).not.toBeVisible()
    })
  })

  describe(':ios: When Launching Deeplink - App Backgrounded', () => {
    it('Then should handle deeplink with all attributes', async () => {
      const deepLinksWithAll = `celo://wallet/pay?address=${E2E_TEST_FAUCET}&amount=0.01&currencyCode=USD&token=cUSD&displayName=TestFaucet`
      await launchDeepLinkFromBackground(deepLinksWithAll)

      const cryptoSymbol = await getCryptoSymbol()
      jestExpect(cryptoSymbol).toBe('cUSD')

      // Fiat amount should match value passed in deeplink
      await waitFor(element(by.id('SendConfirmationToken/SecondaryValue')))
        .toHaveText('$0.01')
        .withTimeout(10 * 1000)

      await waitFor(element(by.id('SendConfirmationRecipient/PrimaryValue')))
        .toHaveText('TestFaucet')
        .withTimeout(10 * 1000)

      // Send Transaction
      await element(by.id('ConfirmButton')).tap()
      await enterPinUiIfNecessary()

      // Return to home screen.
      await waitFor(element(by.id('HomeAction-Send')))
        .toBeVisible()
        .withTimeout(30_000)
    })

    it('Then should error if no address provided', async () => {
      await launchDeepLinkFromBackground(deepLinks.withoutAddress)
      await expect(element(by.id('SendConfirmationToken/PrimaryValue'))).not.toBeVisible()
    })
  })

  describe(':ios: When Opening Deeplink - App in Foreground', () => {
    it('Then should handle deeplink with all attributes', async () => {
      const deepLinksWithAll = `celo://wallet/pay?address=${E2E_TEST_FAUCET}&amount=0.01&currencyCode=USD&token=cUSD&displayName=TestFaucet`
      await openDeepLink(deepLinksWithAll)

      const cryptoSymbol = await getCryptoSymbol()
      jestExpect(cryptoSymbol).toBe('cUSD')

      // Fiat amount should match value passed in deeplink
      await waitFor(element(by.id('SendConfirmationToken/SecondaryValue')))
        .toHaveText('$0.01')
        .withTimeout(10 * 1000)

      await waitFor(element(by.id('SendConfirmationRecipient/PrimaryValue')))
        .toHaveText('TestFaucet')
        .withTimeout(10 * 1000)

      // Send Transaction
      await element(by.id('ConfirmButton')).tap()
      await enterPinUiIfNecessary()

      // Return to home screen.
      await waitFor(element(by.id('HomeAction-Send')))
        .toBeVisible()
        .withTimeout(30_000)
    })

    it('Then should error if no address provided', async () => {
      await openDeepLink(deepLinks.withoutAddress)
      await expect(element(by.id('SendConfirmationToken/PrimaryValue'))).not.toBeVisible()
    })
  })

  // On Android there are two ways to "exit" the app
  // 1. home button
  // 2. back button
  // there is a slight but important difference because with the back button
  // the activity gets destroyed and listeners go away which can cause subtle bugs
  it.skip(':android: Send url while app is in background, back pressed', async () => {
    await reloadReactNative()
    await device.pressBack()
    await launchApp({ url: PAY_URL, newInstance: false })
    await expect(element(by.id('Review'))).toBeVisible()
  })
}
