import jestExpect from 'expect'
import { sleep, waitForElementById } from '../utils/utils'

export default HomeFeed = () => {
  it('should show correct information on tap of feed item', async () => {
    // Load Wallet Home
    await waitForElementById('WalletHome')
    const items = await element(by.id('TransferFeedItem')).getAttributes()

    // Tap the top TransferFeedItem read above. Match it by its label, not by index 0:
    // a transaction from another e2e job can add a new item at the top in between.
    await element(by.id('TransferFeedItem').and(by.label(items.elements[0].label)))
      .atIndex(0)
      .tap()

    // Assert on text based on elements returned earlier. Android's aggregated label
    // joins fields with `, ` while iOS uses spaces — split on both.
    const address = items.elements[0].label.split(/[\s,]+/)[0]
    await expect(element(by.text(address)).atIndex(0)).toBeVisible()

    // TODO(ENG-165): enable after display is standardized between feed and transaction details
    // const amount = items.elements[0].label.match(/(\d+\.\d+)/)[1]
    // await expect(element(by.text(`$${amount}`)).atIndex(0)).toBeVisible()
  })

  it('should load more items on scroll', async () => {
    // Tap back button if present form previous test
    try {
      await element(by.id('BackChevron')).tap()
    } catch {}

    // Load Wallet Home
    await waitForElementById('WalletHome')
    const startingItems = await element(by.id('TransferFeedItem')).getAttributes()

    // Scroll to bottom - Android will scroll forever so we set a static value
    await element(by.id('TransactionList')).scroll(5000, 'down')
    await sleep(5000)

    // Compare initial number of items to new number of items after scroll
    const endingItems = await element(by.id('TransferFeedItem')).getAttributes()
    jestExpect(endingItems.elements.length).toBeGreaterThan(startingItems.elements.length)
  })
}
