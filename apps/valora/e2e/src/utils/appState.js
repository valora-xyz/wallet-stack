// Detox keeps the installed app and its data between spec files (see detox.config.js).
// This mark tells the next spec file which account the app holds, so a spec that restores the
// same account can skip onboarding. The mark is valid for one Detox session (retries included)
// and one device.
const crypto = require('crypto')
const fs = require('fs')
const os = require('os')
const path = require('path')

// global-teardown.js deletes this directory after the run
const MARK_DIR = path.join(os.tmpdir(), 'detox-restored-account')

function markPath() {
  const { device } = require('detox')
  const { session } = require('detox/internals')
  return path.join(MARK_DIR, `${session.id}-${device.id}`)
}

// The mark holds a hash, so the recovery phrase is not written to disk
function accountId(mnemonic) {
  return crypto.createHash('sha256').update(mnemonic).digest('hex')
}

/**
 * @param {string} [mnemonic] Without it, true if the app holds any restored account
 */
function hasRestoredAccount(mnemonic) {
  if (!fs.existsSync(markPath())) {
    return false
  }
  return mnemonic === undefined || fs.readFileSync(markPath(), 'utf8') === accountId(mnemonic)
}

function rememberRestoredAccount(mnemonic) {
  fs.mkdirSync(MARK_DIR, { recursive: true })
  fs.writeFileSync(markPath(), accountId(mnemonic))
}

function forgetRestoredAccount() {
  fs.rmSync(markPath(), { force: true })
}

module.exports = { MARK_DIR, hasRestoredAccount, rememberRestoredAccount, forgetRestoredAccount }
