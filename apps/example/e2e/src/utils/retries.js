import { merge } from 'lodash'
import { retry } from 'ts-retry-promise'
import { forgetRestoredAccount } from './appState'

export const APP_PERMISSIONS = { notifications: 'YES', contacts: 'YES', camera: 'YES' }

const defaultLaunchArgs = {
  newInstance: true,
  launchArgs: {
    detoxPrintBusyIdleResources: 'YES',
    // Use new tx feed from Zerion by default, disable positions
    statsigGateOverrides: 'show_zerion_transaction_feed=true,show_positions=false',
    // prettier will remove the regex escaping backslashes
    // prettier-ignore
    detoxURLBlacklistRegex: '\\("^https://api\.mainnet\.valora\.xyz/getWalletTransactions.*"\\)',
  },
}

export const launchApp = async (customArgs = {}) => {
  // Deep merge customArgs into defaultLaunchArgs
  const launchArgs = merge({}, defaultLaunchArgs, customArgs)
  if (launchArgs.delete || launchArgs.resetAppState) {
    forgetRestoredAccount()
    // Permissions stay granted until the app is uninstalled. On iOS, setting them restarts
    // SpringBoard and took about 35 s in CI, so set them only after an install.
    launchArgs.permissions = merge({}, APP_PERMISSIONS, launchArgs.permissions)
  }

  await retry(
    async () => {
      try {
        const start = Date.now()
        await withTimeout(device.launchApp(launchArgs), LAUNCH_ATTEMPT_TIMEOUT_MS)
        // eslint-disable-next-line no-console
        console.log(`launchApp took ${Math.round((Date.now() - start) / 1000)} s`)
      } catch (error) {
        error.message = `Failed to launch app with error: ${error.message}`
        throw error
      }
    },
    // 3 attempts fit in the 300 s Jest hook timeout
    { retries: 2, delay: 10 * 1000, timeout: 290 * 1000 }
  )
}

// Most launches take under 60 s on CI. A hung launch otherwise blocks until the 300 s
// Jest timeout; give up on the attempt sooner and launch again
const LAUNCH_ATTEMPT_TIMEOUT_MS = 90 * 1000

const withTimeout = (promise, ms) => {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${ms / 1000} s`)), ms)
  })
  // The abandoned launch can still reject later; that must not be an unhandled rejection
  promise.catch(() => {})
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

export const reloadReactNative = async () => {
  await retry(
    async () => {
      try {
        await device.reloadReactNative()
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('Failed to reload react native with error', error)
        await launchApp(defaultLaunchArgs)
      }
    },
    { retries: 5, delay: 10 * 1000, timeout: 30 * 10000 }
  )
}
