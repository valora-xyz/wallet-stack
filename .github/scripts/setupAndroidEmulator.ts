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

const succeeds = (command: string) =>
  // Each check gets its own timeout: adb can block on a device that is offline
  spawnSync('sh', ['-c', command], { stdio: 'ignore', timeout: 30_000 }).status === 0

// Polls a shell command until it exits with 0. Throws after the timeout, so a stuck
// emulator fails the step with a clear message instead of hanging the job.
// Also throws when the optional alive check fails, for example when the emulator crashed.
function waitUntil(
  description: string,
  command: string,
  timeoutSeconds: number,
  aliveCommand?: string
) {
  $.echo(`Waiting for ${description}...`)
  const deadline = Date.now() + timeoutSeconds * 1000
  while (!succeeds(command)) {
    if (aliveCommand && !succeeds(aliveCommand)) {
      throw new Error(`The emulator exited while waiting for ${description}`)
    }
    if (Date.now() > deadline) {
      throw new Error(`Timed out after ${timeoutSeconds}s waiting for ${description}`)
    }
    spawnSync('sleep', ['3'])
  }
}

// The SDK download sometimes breaks off, then sdkmanager fails to unzip the partial archive
// ("Error on ZipFile unknown archive"). sdkmanager keeps partial downloads in
// .downloadIntermediates to resume them and unzips in .temp, so a plain retry can use the broken
// file again. Delete both before the next attempt, so it downloads the archive from the start.
// spawnSync and not $.exec: with $.config.fatal, $.exec throws on the first failure.
function sdkmanagerWithRetry(packageName: string, attempts = 3) {
  const sdkRoot = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT
  for (let attempt = 1; ; attempt++) {
    const result = spawnSync('sdkmanager', [packageName], {
      stdio: ['ignore', 'inherit', 'pipe'],
      encoding: 'utf8',
    })
    process.stderr.write(result.stderr ?? '')
    if (result.status === 0 && !result.stderr.includes('An error occurred')) {
      return
    }
    if (attempt >= attempts) {
      throw new Error(`sdkmanager failed ${attempts} times for ${packageName}`)
    }
    $.echo(`sdkmanager failed (attempt ${attempt} of ${attempts}), deleting its partial downloads`)
    if (sdkRoot) {
      $.rm('-rf', `${sdkRoot}/.downloadIntermediates`, `${sdkRoot}/.temp`)
    }
    spawnSync('sleep', ['10'])
  }
}

sdkmanagerWithRetry(image)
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

// By default the Wi-Fi of all emulators on the host goes through one shared netsim network. The
// emulators of this AVD all have the same Wi-Fi MAC and IP address, so on that network one of
// them loses its connection. Without the netsim Wi-Fi, each emulator has its own network.
// Use the same option for each boot of the ci_boot snapshot, also in the Detox boot args.
const emulatorOptions =
  '-feature -WiFiPacketStream -no-window -gpu swiftshader_indirect -noaudio -no-boot-anim'

const child = spawn(`emulator -avd ${emulatorName} ${emulatorOptions}`, {
  detached: true,
  stdio: 'inherit',
  shell: true,
})

$.echo(`Emulator started, pid: ${child.pid}`)

waitUntil('the boot to complete', '[ "$(adb shell getprop sys.boot_completed)" = 1 ]', 600)

// Maven Central sometimes answers with a 404 for a short time
$.exec(
  `curl -f --retry 5 --retry-all-errors --retry-delay 5 -o ~/test-butler-2.2.1.apk https://repo1.maven.org/maven2/com/linkedin/testbutler/test-butler-app/2.2.1/test-butler-app-2.2.1.apk`
)
// The ci_boot snapshot has the TestButler service running
const startTestButler = (adb: string) => {
  $.exec(`${adb} install -r ~/test-butler-2.2.1.apk`)
  $.echo('Installation complete! Launching the TestButler background service...')
  $.exec(
    `${adb} shell am startservice com.linkedin.android.testbutler/com.linkedin.android.testbutler.ButlerService`
  )
  waitUntil('the TestButler service', `${adb} shell ps | grep -q butler`, 120)
}
startTestButler('adb')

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

// Start the two emulators for Detox here, so a missing network fails this step with a clear
// message. Detox uses an emulator of the AVD that is running already.
const logDir = 'apps/valora/e2e/artifacts'
fs.mkdirSync(logDir, { recursive: true })
const devices = ['emulator-5554', 'emulator-5556']
const port = (device: string) => device.split('-')[1]
// The [-] keeps the pattern from matching the sh -c process that runs the check
const isRunning = (device: string) => `pgrep -f -- "[-]port ${port(device)} " > /dev/null`
const startEmulator = (device: string, attempt: number, snapshotOptions: string) =>
  spawn(
    `emulator -avd ${emulatorName} -port ${port(device)} -read-only ${snapshotOptions} ${emulatorOptions} > ${logDir}/${device}-${attempt}.log 2>&1`,
    { detached: true, stdio: 'ignore', shell: true }
  ).unref()
// VALIDATED: Android reached the internet with its connectivity check
const hasNetwork = (device: string) =>
  `adb -s ${device} shell dumpsys connectivity | grep -q "Active default network: [0-9]" && adb -s ${device} shell dumpsys connectivity | grep -q VALIDATED`
const waitForBootAndNetwork = (device: string) => {
  waitUntil(
    `${device} to boot`,
    `[ "$(adb -s ${device} shell getprop sys.boot_completed)" = 1 ]`,
    240,
    isRunning(device)
  )
  waitUntil(`${device} to have a network`, hasNetwork(device), 120, isRunning(device))
}

// An emulator sometimes loses its network for good. Restart such an emulator up to 2 times
// instead of failing the job. The other emulator keeps running.
// A restart boots from the ci_boot snapshot too: see read-snapshot.txt below.
const maxRestarts = 2
const restarts = new Map<string, number>()
function restartEmulator(device: string, error: unknown) {
  const restart = (restarts.get(device) ?? 0) + 1
  if (restart > maxRestarts) {
    throw error
  }
  restarts.set(device, restart)
  $.echo(`${device}: ${error instanceof Error ? error.message : error}. Restarting it...`)
  succeeds(`adb -s ${device} emu kill; sleep 5; pkill -9 -f -- "[-]port ${port(device)} "`)
  waitUntil(`${device} to exit`, `! ${isRunning(device)}`, 60)
  startEmulator(device, restart + 1, '-snapshot ci_boot')
  try {
    waitForBootAndNetwork(device)
  } catch (restartError) {
    restartEmulator(device, restartError)
  }
}

// A -read-only emulator compares its snapshot name with read-snapshot.txt in the AVD. When they
// differ, it opens the shared disk images for writing to apply the snapshot. When another
// emulator has these images open, that open fails and the emulator segfaults. The writable boot
// above empties read-snapshot.txt. So start the second emulator only after the first one wrote
// ci_boot to it. A boot without -snapshot ci_boot (for example -no-snapshot) uses another name, so
// it crashes the same way while the other emulator runs.
const readSnapshotFile = `${avdHome}/${emulatorName}.avd/read-snapshot.txt`
const [firstDevice, secondDevice] = devices
startEmulator(firstDevice, 1, '-snapshot ci_boot')
try {
  waitUntil(
    `${firstDevice} to record the ci_boot snapshot`,
    `grep -qx ci_boot ${readSnapshotFile}`,
    60,
    isRunning(firstDevice)
  )
} catch (error) {
  // The boot check below restarts the emulator
  $.echo(`${error instanceof Error ? error.message : error}`)
}
startEmulator(secondDevice, 1, '-snapshot ci_boot')
for (const device of devices) {
  try {
    waitForBootAndNetwork(device)
  } catch (error) {
    restartEmulator(device, error)
  }
}

// Before the fix, an emulator lost its network about 45 seconds after the boot. Check that
// both keep it for longer than that. When one loses it, restart Wi-Fi first, then the
// emulator, and check both again for the full time.
const stableSeconds = 90
let stableUntil = Date.now() + stableSeconds * 1000
const giveUpAt = Date.now() + 600_000
$.echo(`Checking that the emulators keep their network for ${stableSeconds}s...`)
while (Date.now() < stableUntil) {
  for (const device of devices) {
    if (succeeds(hasNetwork(device))) {
      continue
    }
    $.echo(`${device} lost its network. Restarting its Wi-Fi...`)
    succeeds(`adb -s ${device} shell svc wifi disable; adb -s ${device} shell svc wifi enable`)
    try {
      waitUntil(`${device} to have a network`, hasNetwork(device), 60)
    } catch {
      restartEmulator(
        device,
        new Error(`${device} lost its network. The tests need the network of both emulators.`)
      )
    }
    stableUntil = Date.now() + stableSeconds * 1000
    if (stableUntil > giveUpAt) {
      throw new Error('The network of the emulators did not stay up for 10 minutes')
    }
  }
  spawnSync('sleep', ['15'])
}
$.echo('Both emulators have a network')
