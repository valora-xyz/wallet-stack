import { spawn, spawnSync } from 'child_process'
import * as $ from 'shelljs'
import yargs from 'yargs'

$.config.fatal = true

const argv = yargs(process.argv.slice(2))
  .options({
    image: {
      type: 'string',
      demandOption: true,
    },
    emulatorName: {
      type: 'string',
      demandOption: true,
    },
  })
  .parseSync()

const { image, emulatorName } = argv

// Polls a shell command until it exits with 0. Throws after the timeout, so a stuck
// emulator fails the step with a clear message instead of hanging the job.
function waitUntil(description: string, command: string, timeoutSeconds: number) {
  $.echo(`Waiting for ${description}...`)
  const deadline = Date.now() + timeoutSeconds * 1000
  // Each check gets its own timeout too: adb can block on a device that is offline
  while (spawnSync('sh', ['-c', command], { stdio: 'ignore', timeout: 30_000 }).status !== 0) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out after ${timeoutSeconds}s waiting for ${description}`)
    }
    spawnSync('sleep', ['3'])
  }
}

$.exec(`sdkmanager "${image}"`)
$.exec(`avdmanager create avd --force --name ${emulatorName} --package "${image}" --device pixel`)

const iniLocation = `~/.android/avd/${emulatorName}.ini`
$.echo('hw.cpu.ncore=1').toEnd(iniLocation)
$.echo('hw.ramSize=4096').toEnd(iniLocation)
$.echo('hw.sdCard=yes').toEnd(iniLocation)
$.echo('sdcard.size=1000M').toEnd(iniLocation)

const child = spawn(
  `emulator -avd ${emulatorName} -no-window -gpu swiftshader_indirect -noaudio -no-boot-anim`,
  { detached: true, stdio: 'inherit', shell: true }
)

$.echo(`Emulator started, pid: ${child.pid}`)

waitUntil('the boot to complete', '[ "$(adb shell getprop sys.boot_completed)" = 1 ]', 600)

$.exec(
  `curl -f -o ~/test-butler-2.2.1.apk https://repo1.maven.org/maven2/com/linkedin/testbutler/test-butler-app/2.2.1/test-butler-app-2.2.1.apk`
)
$.exec('adb install -r ~/test-butler-2.2.1.apk')
$.echo('Installation complete! Launching the TestButler background service...')
$.exec(
  'adb shell am startservice com.linkedin.android.testbutler/com.linkedin.android.testbutler.ButlerService'
)
waitUntil('the TestButler service', 'adb shell ps | grep -q butler', 120)

$.echo('Background service running! Saving snapshot...')
$.exec('timeout 300 adb emu avd snapshot save ci_boot')
$.echo('Snapshot saved! Killing emulator...')
// child is the /bin/sh wrapper; with dash as /bin/sh, killing it leaves the emulator running
$.exec('adb emu kill')

waitUntil('the emulator to leave adb', '! adb devices | grep -q emulator', 120)
// Detox refuses to boot the AVD while the old process still holds its lock.
// The [q] keeps pgrep from matching the sh -c process that runs this check.
waitUntil('the emulator process to exit', '! pgrep -f "[q]emu-system" > /dev/null', 120)
$.echo('Emulator is off')
