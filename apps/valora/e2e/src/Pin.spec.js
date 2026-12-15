import PINChange from './usecases/PINChange'
import PINRequire from './usecases/PINRequire'
import { forgetRestoredAccount } from './utils/appState'
import { launchApp } from './utils/retries'
import { quickOnboarding } from './utils/utils'

describe('Given PIN', () => {
  beforeEach(async () => {
    await launchApp({
      delete: true,
      permissions: { notifications: 'YES', contacts: 'YES' },
    })
    await quickOnboarding()
  })

  afterAll(async () => {
    // These tests change the PIN settings, so the next spec file needs a fresh install
    forgetRestoredAccount()
  })

  describe('When Requiring Pin', PINRequire)
  describe('When Changing Pin', PINChange)
})
