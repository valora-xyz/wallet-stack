// Make sure `FirebaseApp.configure()` is in the AppDelegate.
// @react-native-firebase/app < 27 anchors it on `factory.startReactNative(`, which the
// Expo SDK 58 AppDelegate no longer has (the scene delegate starts React Native now).
// Without this, the plugin only logs a warning and Firebase is never configured.
// Remove this plugin once @react-native-firebase is on 27.0.0 or later.
const { withAppDelegate } = require('expo/config-plugins')
const { mergeContents } = require('@expo/config-plugins/build/utils/generateCode')

const CONFIGURE = 'FirebaseApp.configure()'
const IMPORT = 'import FirebaseCore'

function addFirebaseConfigure(contents) {
  if (contents.includes(CONFIGURE)) {
    return contents
  }
  if (!contents.includes(IMPORT)) {
    contents = contents.replace(/^((?:internal )?import Expo)$/m, `$1\n${IMPORT}`)
  }
  return mergeContents({
    tag: 'valora/firebase-app-configure',
    src: contents,
    newSrc: `    ${CONFIGURE}`,
    anchor:
      /return super\.application\(application, didFinishLaunchingWithOptions: launchOptions\)/,
    offset: 0,
    comment: '//',
  }).contents
}

module.exports = (config) =>
  withAppDelegate(config, (config) => {
    config.modResults.contents = addFirebaseConfigure(config.modResults.contents)
    return config
  })

module.exports.addFirebaseConfigure = addFirebaseConfigure
