import { celoEducation } from '../utils/celoEducation'
import { waitForElementById } from '../utils/utils'

const swipeThrough = async (direction = 'left', swipes = 3) => {
  for (let i = 0; i < swipes; i++) {
    await element(by.id('ScrollContainer')).swipe(direction)
  }
}

const tapThrough = async (direction = 'forward', steps = 3) => {
  if (direction === 'forward') {
    for (let i = 0; i < steps; i++) {
      await waitForElementById('Education/progressButton', { tap: true })
    }
  } else {
    for (let i = 0; i < steps; i++) {
      await waitForElementById('Education/BackIcon', { tap: true })
    }
  }
}

const progressButtonCheck = async (text = 'Next', timeout = 10 * 1000) => {
  await waitFor(element(by.text(text).withAncestor(by.id('Education/progressButton'))))
    .toBeVisible()
    .withTimeout(timeout)
}

// On the New Architecture the notification View only groups its children in React, not in the
// native view tree, so match the call to action button by its own testID
const LEARN_MORE_BUTTON = 'celo_asset_education/CallToActions/Learn More/Button'

export default CeloEducation = () => {
  beforeAll(async () => {
    await waitForElementById('WalletHome/NotificationBell', { tap: true })
    await waitForElementById('NotificationView/celo_asset_education')
    await element(by.id(LEARN_MORE_BUTTON)).tap()
  })

  it('should be able to navigate with swipes', async () => {
    await swipeThrough()
    await waitForElementById('Education/BackIcon')
    await progressButtonCheck('Done')
    await swipeThrough('right')
    await waitForElementById('Education/CloseIcon')
    await progressButtonCheck('Next')
  })

  it("should be able to navigate with 'Next' & 'Back' button taps", async () => {
    await tapThrough()
    await progressButtonCheck('Done')
    await tapThrough('back')
    await waitForElementById('Education/CloseIcon')
    await progressButtonCheck('Next')
  })

  it('should be able to close CELO education carousel', async () => {
    await waitForElementById('Education/CloseIcon', { tap: true })
    await waitForElementById('NotificationView/celo_asset_education')
  })

  it('should be able to complete CELO education carousel', async () => {
    await element(by.id(LEARN_MORE_BUTTON)).tap()
    await celoEducation()
    await waitForElementById('Tab/Home')
  })
}
