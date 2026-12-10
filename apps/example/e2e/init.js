import { execSync } from 'child_process'
import { launchApp } from './src/utils/retries'
import { sleep } from './src/utils/utils'

// An emulator sometimes comes up without a network. Then the app stays on "Connecting…" and
// every spec on that emulator fails in onboarding. Give a fresh boot some time, restart Wi-Fi
// once, then fail with a clear message instead of letting the tests time out one by one.
async function ensureAndroidNetwork() {
  const adbShell = (command) => execSync(`adb -s ${device.id} shell ${command}`).toString()
  const hasNetwork = () =>
    !adbShell('dumpsys connectivity').includes('Active default network: none')
  const waitForNetwork = async (seconds) => {
    for (let waited = 0; waited < seconds; waited += 3) {
      if (hasNetwork()) return true
      await sleep(3000)
    }
    return hasNetwork()
  }

  if (await waitForNetwork(30)) return
  // eslint-disable-next-line no-console
  console.warn(`${device.id} has no network, restarting Wi-Fi`)
  adbShell('svc wifi disable')
  adbShell('svc wifi enable')
  if (await waitForNetwork(60)) return
  throw new Error(`${device.id} has no network connection, also after a Wi-Fi restart`)
}

beforeAll(async () => {
  if (device.getPlatform() === 'android') {
    await ensureAndroidNetwork()
  }
  // Install app if not present
  await device.installApp()
  await launchApp({
    newInstance: false,
  })
})
