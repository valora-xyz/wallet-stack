import { spawn, spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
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

// Hardware settings live in the AVD's config.ini; the <name>.ini next to it only points to the AVD.
// Detox runs two emulators on a 4 vCPU / 16 GB runner, so each one gets 2 cores and 3 GB.
const avdHome = process.env.ANDROID_AVD_HOME ?? `${os.homedir()}/.android/avd`
const configIni = `${avdHome}/${emulatorName}.avd/config.ini`
const hardware: Record<string, string> = {
  'hw.cpu.ncore': '2',
  'hw.ramSize': '3072',
  'hw.sdCard': 'yes',
  'sdcard.size': '1000M',
}
const keptLines = fs
  .readFileSync(configIni, 'utf8')
  .split('\n')
  .filter((line) => line && !(line.split('=')[0].trim() in hardware))
const hardwareLines = Object.entries(hardware).map(([key, value]) => `${key}=${value}`)
fs.writeFileSync(configIni, [...keptLines, ...hardwareLines].join('\n') + '\n')
$.echo(`${configIni}:\n${fs.readFileSync(configIni, 'utf8')}`)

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

// Animations slow the slower hosted machine down and make Espresso wait for idle
for (const setting of [
  'window_animation_scale',
  'transition_animation_scale',
  'animator_duration_scale',
]) {
  $.exec(`adb shell settings put global ${setting} 0`)
}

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
