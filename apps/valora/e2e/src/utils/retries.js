import { execFile } from 'child_process'
import { merge } from 'lodash'
import { retry } from 'ts-retry-promise'
import { promisify } from 'util'
import { forgetRestoredAccount } from './appState'

const execFileAsync = promisify(execFile)
const BUNDLE_ID = 'co.clabs.valora.dev'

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
  const start = Date.now()
  let launchArgs = merge({}, defaultLaunchArgs, customArgs)
  if (launchArgs.delete || launchArgs.resetAppState) {
    forgetRestoredAccount()
    // Permissions stay granted until the app is uninstalled. On iOS, setting them restarts
    // SpringBoard and took about 35 s in CI, so set them only after an install.
    launchArgs.permissions = merge({}, APP_PERMISSIONS, launchArgs.permissions)
  }
  if (device.getPlatform() === 'ios' && launchArgs.permissions) {
    const { delete: reinstall, resetAppState, permissions, ...args } = launchArgs
    if (reinstall || resetAppState) {
      await device.uninstallApp()
      await device.installApp()
    }
    await setIosPermissions(permissions)
    // The app was just installed, so it does not run. Detox would still terminate it first, and
    // that `simctl terminate` right after the SpringBoard restart always failed with "SpringBoard
    // probably crashed" in CI; sometimes Detox's retry of it then hung for minutes.
    launchArgs = { ...args, newInstance: false }
  }

  let attempt = 0
  await retry(
    async () => {
      try {
        const attemptStart = Date.now()
        // A later attempt follows a hung launch: let Detox terminate that app first
        const args = attempt++ === 0 ? launchArgs : { ...launchArgs, newInstance: true }
        await withTimeout(device.launchApp(args), LAUNCH_ATTEMPT_TIMEOUT_MS, killHungApp)
        // eslint-disable-next-line no-console
        console.log(`launchApp took ${Math.round((Date.now() - attemptStart) / 1000)} s`)
      } catch (error) {
        error.message = `Failed to launch app with error: ${error.message}`
        throw error
      }
    },
    // 3 attempts fit in the 300 s Jest hook timeout, with the install and permissions above
    { retries: 2, delay: 10 * 1000, timeout: 290 * 1000 - (Date.now() - start) }
  )
}

// Most launches take under 60 s on CI. A hung launch otherwise blocks until the 300 s
// Jest timeout; give up on the attempt sooner and launch again
const LAUNCH_ATTEMPT_TIMEOUT_MS = 90 * 1000

const pendingTimers = new Set()

// When Jest times out the hook, the attempt is still pending. Its timer must not fire after the
// spec file ends: `device` is gone then, and the error fails the next spec file.
export const clearLaunchTimers = () => {
  pendingTimers.forEach(clearTimeout)
  pendingTimers.clear()
}

const withTimeout = (promise, ms, onTimeout) => {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(async () => {
      pendingTimers.delete(timer)
      await onTimeout()
      reject(new Error(`no answer within ${ms / 1000} s`))
    }, ms)
    pendingTimers.add(timer)
  })
  // The abandoned launch can still reject later; that must not be an unhandled rejection
  promise.catch(() => {})
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer)
    pendingTimers.delete(timer)
  })
}

// A hung `simctl launch` blocks every later simctl call for the app (terminate, uninstall) until
// the app process ends: in CI they waited 67 to 300 s. Simulator apps are host processes, so kill
// it here; the hung launch then returns and the next attempt starts clean. A hung `simctl
// terminate` has no app process to kill, so also kill the simctl calls for the app.
const killHungApp = async () => {
  if (device.getPlatform() !== 'ios') return
  for (const pattern of [
    `/Devices/${device.id}/data/Containers/Bundle/Application/`,
    `simctl (launch|terminate) ${device.id} ${BUNDLE_ID}`,
  ]) {
    await execFileAsync('pkill', ['-9', '-f', pattern]).catch(
      () => {} // exit code 1: no such process
    )
  }
}

const simctl = (...args) => execFileAsync('xcrun', ['simctl', ...args], { timeout: 60_000 })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// SpringBoard sets a non-zero state for this key when its startup is over
const SPRINGBOARD_STARTED = 'com.apple.springboard.finishedstartup'
const springBoardStarted = async () => {
  // Prints "<key> <state>"
  const { stdout } = await simctl('spawn', device.id, 'notifyutil', '-g', SPRINGBOARD_STARTED)
  return !stdout.trim().endsWith(' 0')
}
const SPRINGBOARD_START_TIMEOUT_MS = 90 * 1000
// Without the key: in CI, no launch that started 15 s or more after a SpringBoard restart hung
const SPRINGBOARD_START_FALLBACK_MS = 15 * 1000
const SIMCTL_PRIVACY_ACTIONS = { YES: 'grant', NO: 'revoke', unset: 'reset' }

// Detox sets each permission with applesimutils, which stops SpringBoard and returns at once,
// and then launches the app. A launch that started while SpringBoard still restarted sometimes
// hung for minutes in CI. So only the notifications permission restarts SpringBoard here
// (simctl sets the others), and the launch waits until SpringBoard is back.
const setIosPermissions = async ({ notifications, ...others }) => {
  for (const [service, value] of Object.entries(others)) {
    await simctl('privacy', device.id, SIMCTL_PRIVACY_ACTIONS[value], service, BUNDLE_ID)
  }
  if (!notifications) return

  const hasStartedKey = await springBoardStarted()
  await simctl('spawn', device.id, 'notifyutil', '-s', SPRINGBOARD_STARTED, '0')
  const start = Date.now()
  await execFileAsync(
    'applesimutils',
    [
      '--byId',
      device.id,
      '--bundle',
      BUNDLE_ID,
      '--setPermissions',
      `notifications=${notifications}`,
    ],
    { timeout: 60_000 }
  )
  if (!hasStartedKey) {
    // eslint-disable-next-line no-console
    console.warn(`No ${SPRINGBOARD_STARTED} state, waiting ${SPRINGBOARD_START_FALLBACK_MS} ms`)
    await sleep(SPRINGBOARD_START_FALLBACK_MS)
    return
  }
  while (!(await springBoardStarted())) {
    if (Date.now() - start > SPRINGBOARD_START_TIMEOUT_MS) {
      // eslint-disable-next-line no-console
      console.warn(`SpringBoard did not restart within ${SPRINGBOARD_START_TIMEOUT_MS / 1000} s`)
      return
    }
    await sleep(1000)
  }
  // eslint-disable-next-line no-console
  console.log(`SpringBoard restarted in ${Math.round((Date.now() - start) / 1000)} s`)
}

export const reloadReactNative = async () => {
  // On Android, Detox's reload leaks views of the old React tree (see navigateToHome). A stale
  // screen can then cover the new one and take its taps. A relaunch also restarts the JS app.
  if (device.getPlatform() === 'android') {
    await launchApp()
    return
  }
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
