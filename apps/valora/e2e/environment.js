const { DetoxCircusEnvironment } = require('detox/runners/jest')
const { forgetRestoredAccount } = require('./src/utils/appState')

// Events after which the app can be in any state
const FAILURE_EVENTS = ['test_fn_failure', 'hook_failure', 'error']

class CustomDetoxEnvironment extends DetoxCircusEnvironment {
  async handleTestEvent(event, state) {
    try {
      await super.handleTestEvent(event, state)
    } finally {
      if (FAILURE_EVENTS.includes(event.name)) {
        // The next spec file reinstalls the app. Without a Detox worker (failed init) the app
        // was not touched, and device.id throws: keep the original failure visible instead.
        try {
          forgetRestoredAccount()
        } catch (error) {
          console.warn(`Could not clear the restored account mark: ${error.message}`)
        }
      }
    }
  }
}

module.exports = CustomDetoxEnvironment
