import HomeFeed from './usecases/HomeFeed'
import { launchApp } from './utils/retries'
import { quickOnboarding } from './utils/utils'

describe('Home feed', () => {
  beforeAll(async () => {
    await quickOnboarding()
  })

  describe('when loaded', HomeFeed)
})
