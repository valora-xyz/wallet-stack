// Expo derives the iOS project name from the app name "Valora (dev)"
const iosName = 'Valoradev'
const derivedDataPath = 'ios/build'
const sdk = 'iphonesimulator'

module.exports = {
  testRunner: {
    args: {
      $0: 'jest',
      config: require.resolve('./e2e/jest.config.js'),
      _: ['e2e'],
    },
    forwardEnv: true,
  },
  behavior: {
    init: {
      // e2e/init.js reinstalls the app only when a spec file needs a fresh install
      reinstallApp: false,
    },
  },
  apps: {
    'ios.release': {
      type: 'ios.app',
      binaryPath: `${derivedDataPath}/Build/Products/Release-${sdk}/${iosName}.app`,
      build: `set -o pipefail && xcodebuild -workspace ios/${iosName}.xcworkspace -scheme ${iosName} -configuration Release -sdk iphonesimulator -derivedDataPath ${derivedDataPath} 2>&1 | npx excpretty ./`,
    },
    'ios.debug': {
      type: 'ios.app',
      binaryPath: `${derivedDataPath}/Build/Products/Debug-${sdk}/${iosName}.app`,
      build: `set -o pipefail && xcodebuild -workspace ios/${iosName}.xcworkspace -scheme ${iosName} -configuration Debug -sdk iphonesimulator -derivedDataPath ${derivedDataPath} 2>&1 | npx excpretty ./`,
    },
    'android.debug': {
      type: 'android.apk',
      binaryPath: 'android/app/build/outputs/apk/debug/app-debug.apk',
      build:
        'cd android && ./gradlew app:assembleDebug app:assembleAndroidTest -DtestBuildType=debug',
    },
    'android.release': {
      type: 'android.apk',
      binaryPath: 'android/app/build/outputs/apk/release/app-release.apk',
      build:
        'cd android && ./gradlew app:assembleRelease app:assembleAndroidTest -DtestBuildType=release',
    },
  },
  devices: {
    simulator: {
      type: 'ios.simulator',
      device: {
        type: 'iPhone SE (3rd generation)',
      },
    },
    'simulator.17.2': {
      type: 'ios.simulator',
      device: {
        type: 'iPhone SE (3rd generation)',
        os: 'iOS 17.2',
      },
    },
    'simulator.18.5': {
      type: 'ios.simulator',
      device: {
        type: 'iPhone SE (3rd generation)',
        os: 'iOS 18.5',
      },
    },
    'simulator.26.4': {
      type: 'ios.simulator',
      device: {
        type: 'iPhone SE (3rd generation)',
        os: 'iOS 26.4',
      },
    },
    emulator: {
      type: 'android.emulator',
      device: {
        avdName: 'Pixel_API_29_AOSP_x86_64',
      },
      utilBinaryPaths: ['./e2e/test-butler-app.apk'],
    },
  },
  configurations: {
    'ios.debug': {
      device: 'simulator',
      app: 'ios.debug',
    },
    'ios.release': {
      device: 'simulator',
      app: 'ios.release',
    },
    'ios.release.17.2': {
      device: 'simulator.17.2',
      app: 'ios.release',
    },
    'ios.release.18.5': {
      device: 'simulator.18.5',
      app: 'ios.release',
    },
    'ios.release.26.4': {
      device: 'simulator.26.4',
      app: 'ios.release',
    },
    'android.debug': {
      device: 'emulator',
      app: 'android.debug',
    },
    'android.release': {
      device: 'emulator',
      app: 'android.release',
    },
  },
}
