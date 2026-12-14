import { hasRestoredAccount } from './src/utils/appState'
import { launchApp } from './src/utils/retries'

beforeAll(async () => {
  // Start from a fresh install, unless the previous spec file left a restored account in the app
  // and none of its tests failed. quickOnboarding reinstalls the app if it needs another account.
  if (!hasRestoredAccount()) {
    await device.uninstallApp()
    await device.installApp()
  }
  await launchApp()
})
