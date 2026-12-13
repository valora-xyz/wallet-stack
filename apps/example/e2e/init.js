import { hasDefaultAccount } from './src/utils/appState'
import { launchApp } from './src/utils/retries'

beforeAll(async () => {
  // Start from a fresh install, unless the previous spec file left the default account
  // in the app and none of its tests failed
  if (!hasDefaultAccount()) {
    await device.uninstallApp()
    await device.installApp()
  }
  await launchApp()
})
