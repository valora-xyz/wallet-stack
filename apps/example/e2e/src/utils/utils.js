import { DEFAULT_PIN } from '../utils/consts'
import { hasRestoredAccount, rememberRestoredAccount } from './appState'
import { launchApp } from './retries'

const { E2E_WALLET_MNEMONIC } = process.env

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export class TimeoutError extends Error {
  constructor(message) {
    super(message)
    this.name = 'TimeoutError'
  }
}

export async function enterPinUi(pin = DEFAULT_PIN) {
  try {
    await device.disableSynchronization()
    await sleep(250)
    for (const digit of pin) {
      try {
        if (device.getPlatform() === 'ios') {
          await element(by.id(`digit${digit}`))
            .atIndex(1)
            .tap()
        } else {
          await element(by.id(`digit${digit}`))
            .atIndex(0)
            .tap()
        }
      } catch {
        await element(by.id(`digit${digit}`)).tap()
      }
    }
  } catch {
    console.warn('Error entering Pin')
  } finally {
    await device.enableSynchronization()
  }
}

async function isTextPresent(text) {
  try {
    await expect(element(by.text(text))).toExist()
    return true
  } catch {
    return false
  }
}

export async function enterPinUiIfNecessary() {
  if (await isTextPresent('Enter PIN')) {
    await enterPinUi()
  }
}

export async function isElementVisible(elementId, index) {
  try {
    if (index === undefined) {
      await expect(element(by.id(elementId))).toBeVisible()
      return true
    } else {
      await expect(element(by.id(elementId)).atIndex(index)).toBeVisible()
      return true
    }
  } catch (e) {
    return false
  }
}

// Scrolls a fixed distance at a time until the element is visible, at most maxScrolls times.
// Detox's scrollTo(edge) can wait forever on iOS: its scroll-to-edge loop and touch wait have
// no time limit, so the action never returns and every later test in the spec times out.
export async function scrollUntilVisible(
  scrollViewId,
  elementId,
  { direction = 'down', step = 400, maxScrolls = 15 } = {}
) {
  for (let i = 0; i < maxScrolls && !(await isElementVisible(elementId)); i++) {
    try {
      await element(by.id(scrollViewId)).scroll(step, direction)
    } catch {
      // At the edge: nothing more to scroll
      break
    }
  }
}

/**
 * Waits until one of the elements is visible
 * @param {string[]} testIDs - The elements to wait for by testID, checked in this order.
 * @param {number} [timeout=30000] - The time to wait in ms
 * @returns {Promise<string>} The testID of the first visible element
 */
export async function waitForFirstVisibleElementById(testIDs, timeout = 30_000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    for (const testID of testIDs) {
      if (await isElementVisible(testID)) {
        return testID
      }
    }
    await sleep(500)
  }
  throw new TimeoutError(`None of the elements ${testIDs.join(', ')} became visible`)
}

export async function waitForElementById(testID, { timeout = 10000, index = 0, tap = false } = {}) {
  try {
    const elementMatcher =
      index === 0 ? element(by.id(testID)) : element(by.id(testID)).atIndex(index)

    await waitFor(elementMatcher).toBeVisible().withTimeout(timeout)

    if (tap) {
      index === 0
        ? await element(by.id(testID)).tap()
        : await element(by.id(testID)).atIndex(index).tap()
    }
  } catch {
    throw new Error(`Element with testID '${testID}' not found`)
  }
}

/**
 * Restores the wallet, or keeps the app if an earlier spec file restored the same wallet
 * @returns {Promise<boolean>} true if it kept the app, which e2e/init.js launched with the wallet
 */
export async function quickOnboarding({
  mnemonic = process.env.E2E_WALLET_MNEMONIC,
  cloudBackupEnabled = false,
} = {}) {
  const canReuseApp = !!mnemonic && !cloudBackupEnabled
  if (canReuseApp && hasRestoredAccount(mnemonic)) {
    // An earlier spec file restored this account, and e2e/init.js relaunched the app
    try {
      await waitForElementById('HomeAction-Send', { timeout: 30_000 })
      return true
    } catch {
      // Unexpected screen: reinstall the app and restore the account below
      await launchApp({ delete: true })
    }
  } else if (hasRestoredAccount()) {
    // The app holds another account
    await launchApp({ delete: true })
  }

  try {
    // Tap Restore Account
    await element(by.id('RestoreAccountButton')).tap()

    // Accept Terms - if present
    try {
      await scrollUntilVisible('scrollView', 'AcceptTermsButton')
      await expect(element(by.id('AcceptTermsButton'))).toBeVisible()
      await element(by.id('AcceptTermsButton')).tap()
    } catch {}

    // Set pin
    await enterPinUi()
    // Verify pin
    await enterPinUi()

    if (cloudBackupEnabled) {
      await waitFor(element(by.text('From recovery phrase')))
        .toBeVisible()
        .withTimeout(10000)
      await element(by.text('From recovery phrase')).tap()
    }

    // Restore existing wallet
    await waitFor(element(by.id('connectingToCeloBanner')))
      .not.toBeVisible()
      .withTimeout(20000)

    // Input Wallet Backup Key
    await waitForElementById('ImportWalletBackupKeyInputField', {
      tap: true,
    })

    if (device.getPlatform() === 'ios') {
      await element(by.id('ImportWalletBackupKeyInputField')).replaceText(mnemonic)
      // iOS workaround: replaceText doesn't fire onChangeText, so the Restore button
      // stays disabled. Typing a trailing newline triggers it.
      await element(by.id('ImportWalletBackupKeyInputField')).typeText('\n')
    } else {
      // Android workaround: replaceText fails silently on this multiline +
      // visible-password TextInput, so the text never reaches React state. Use
      // typeText instead, which actually delivers the input.
      await element(by.id('ImportWalletBackupKeyInputField')).typeText(mnemonic + '\n')
      await device.pressBack() // close the keyboard so the Restore button is reachable
    }

    await scrollIntoView('Restore', 'ImportWalletKeyboardAwareScrollView')
    await waitForElementById('ImportWalletButton', {
      tap: true,
    })
    // Wait for the wallet to be restored: it shows one of these screens next
    let nextScreen = await waitForFirstVisibleElementById([
      'ConfirmUseAccountDialog/PrimaryAction',
      'PhoneVerificationSkipHeader',
      'HomeAction-Send',
    ])

    if (nextScreen === 'ConfirmUseAccountDialog/PrimaryAction') {
      // case where account not funded yet. continue with onboarding.
      await element(by.id('ConfirmUseAccountDialog/PrimaryAction')).tap()
      nextScreen = await waitForFirstVisibleElementById([
        'PhoneVerificationSkipHeader',
        'HomeAction-Send',
      ])
    }

    // this onboarding step is bypassed for already verified wallets
    if (nextScreen === 'PhoneVerificationSkipHeader') {
      // Skip Phone Verification
      await element(by.id('PhoneVerificationSkipHeader')).tap()
    }

    // Assert on Wallet Home Screen
    await expect(element(by.id('HomeAction-Send'))).toBeVisible()
    if (canReuseApp) {
      rememberRestoredAccount(mnemonic)
    }
  } catch {} // Don't throw an error just silently continue
  return false
}

/**
 * Scrolls to an element within another
 * @param {string} scrollTo - The element to scroll to by text.
 * @param {string} scrollIn - The element to scroll within to by testID.
 * @param {number} [speed=350] -  The speed at which to scroll
 * @param {string} [direction='down'] - The direction of which to scroll
 */
export async function scrollIntoView(scrollTo, scrollIn, speed = 350, direction = 'down') {
  try {
    await waitFor(element(by.text(scrollTo)))
      .toBeVisible()
      .whileElement(by.id(scrollIn))
      .scroll(speed, direction)
  } catch {}
}

/**
 * Scrolls to an element by testID within another
 * @param {string} scrollTo - The element to scroll to by testID.
 * @param {string} scrollIn - The element to scroll within to by testID.
 * @param {number} [speed=350] -  The speed at which to scroll
 * @param {string} [direction='down'] - The direction of which to scroll
 */
export async function scrollIntoViewByTestId(scrollTo, scrollIn, speed = 350, direction = 'down') {
  try {
    await waitFor(element(by.id(scrollTo)))
      .toBeVisible()
      .whileElement(by.id(scrollIn))
      .scroll(speed, direction)
  } catch {}
}

/**
 * Gets first most matching text by testID for no matches, one match or many matches
 * @param {string} elementId The element to get text from by testID
 * @returns {(string|null)} The text of the element or null if not found
 */
export async function getElementText(elementId) {
  try {
    const match = await element(by.id(elementId)).getAttributes()
    if (device.getPlatform() === 'ios') {
      return match.label ? match.label : (match.elements[0].label ?? null)
    } else {
      return match.text ?? null
    }
  } catch {}
}

/**
 * Gets list of matching text elements by testID - iOS only
 * https://github.com/wix/Detox/issues/3196
 * @param {string} elementId The element to get text from by testID
 * @returns {(string[])} An array of element(s) text
 */
export async function getElementTextList(elementId) {
  try {
    const found = await element(by.id(elementId)).getAttributes()
    return found.elements.map((element) => element.label)
  } catch {}
  try {
    const elementText = await getElementText(elementId)
    if (elementText) return [elementText]
  } catch {}
  return []
}

export const getDisplayAddress = (address) => {
  return `${address.slice(0, 6)}...${address.slice(-4)}`
}
