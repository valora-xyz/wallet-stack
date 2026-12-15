import { execFile, spawn } from 'child_process'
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

// Watches the simulator log, so it sends nothing to the app. Resolves `started` when the
// log stream runs and `background` when the app goes to the background: Detox starts its
// "DetoxBackground" task in the app then, and UIKit logs it.
// The app sends and gets nothing while it waits here, so a long timeout costs only time on
// failure. In CI, Settings sometimes took 15 to 30 s to come to the front.
const watchForBackground = (timeoutMs = 60_000) => {
  const stream = spawn('xcrun', [
    'simctl',
    'spawn',
    device.id,
    'log',
    'stream',
    '--style',
    'compact',
    '--predicate',
    // The process is the app executable, named by Expo after the app name "Valora (dev)"
    'process == "Valoradev" AND subsystem == "com.apple.UIKit" AND eventMessage BEGINSWITH "Will add backgroundTask with taskName: DetoxBackground"',
  ])
  let onStarted
  const started = new Promise((resolve) => (onStarted = resolve))
  const background = new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`The app did not go to the background within ${timeoutMs} ms`)),
      timeoutMs
    )
    let output = ''
    stream.stdout.on('data', (data) => {
      onStarted()
      output += data
      // Only log rows start with a date; the header repeats the predicate
      if (/^\d{4}-\d{2}-\d{2} .*taskName: DetoxBackground/m.test(output)) {
        clearTimeout(timer)
        resolve()
      }
    })
    stream.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
  })
  // Handled by the caller; this only avoids an unhandled rejection when the caller stops early
  background.catch(() => {})
  return { started, background, stop: () => stream.kill() }
}

// Opens the URL in the running app after it was in the background, as when the user
// taps a link outside the app. Detox must not send a request to the app while it is in
// the background: in CI such requests often get no answer, and after ~30s iOS
// suspends the app and the Detox connection drops. So:
// 1. While the app is active, Detox queues the URL in the app. The app opens a queued
//    URL only when it becomes active again.
// 2. simctl brings Settings to the front, and the test waits until the simulator log
//    shows that the app went to the background (no fixed wait: this took 1 to 30 s in CI).
// 3. launchApp without a URL brings the app back with simctl, which opens the queued
//    URL. Only then does Detox talk to the app again.
const launchDeepLinkFromBackground = async (url) => {
  await navigateToHome()
  await device.openURL({ url, delayPayload: true })
  const watcher = watchForBackground()
  try {
    // The timeout of `background` also ends this wait if the stream never starts
    await Promise.race([watcher.started, watcher.background])
    await execFileAsync('xcrun', ['simctl', 'launch', device.id, 'com.apple.Preferences'])
    await watcher.background
  } finally {
    watcher.stop()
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
