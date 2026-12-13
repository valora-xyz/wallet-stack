// Detox keeps the installed app and its data between spec files (see detox.config.js).
// This mark tells the next spec file that the app holds the default e2e account, so it can skip
// onboarding. The mark is valid for one Detox session (retries included) and one device.
const fs = require('fs')
const os = require('os')
const path = require('path')

// global-teardown.js deletes this directory after the run
const MARK_DIR = path.join(os.tmpdir(), 'detox-default-account')

function markPath() {
  const { device } = require('detox')
  const { session } = require('detox/internals')
  return path.join(MARK_DIR, `${session.id}-${device.id}`)
}

function hasDefaultAccount() {
  return fs.existsSync(markPath())
}

function rememberDefaultAccount() {
  fs.mkdirSync(MARK_DIR, { recursive: true })
  fs.writeFileSync(markPath(), '')
}

function forgetDefaultAccount() {
  fs.rmSync(markPath(), { force: true })
}

module.exports = { MARK_DIR, hasDefaultAccount, rememberDefaultAccount, forgetDefaultAccount }
