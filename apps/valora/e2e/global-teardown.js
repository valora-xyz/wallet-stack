const fs = require('fs')
const { MARK_DIR } = require('./src/utils/appState')

async function globalTeardown() {
  try {
    await require('detox/runners/jest').globalTeardown()
  } finally {
    fs.rmSync(MARK_DIR, { recursive: true, force: true })
  }
}

module.exports = globalTeardown
