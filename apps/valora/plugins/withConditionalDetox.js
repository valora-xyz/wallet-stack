const { withAppBuildGradle, withPlugins, withSettingsGradle } = require('@expo/config-plugins')

// Build Detox's Android library from its source in node_modules instead of the prebuilt AAR,
// so that the Android part of patches/detox+*.patch takes effect.
const DETOX_SOURCE_MARKER = '// detox-from-source'

const SETTINGS_GRADLE = `
${DETOX_SOURCE_MARKER}
include ':detox'
def detoxPackageJson = new File(["node", "--print", "require.resolve('detox/package.json')"].execute(null, rootDir).text.trim())
project(':detox').projectDir = new File(detoxPackageJson.parentFile, "android/detox")
`

const APP_BUILD_GRADLE = `
${DETOX_SOURCE_MARKER}
android {
    defaultConfig {
        missingDimensionStrategy 'detox', 'full'
    }
}
configurations.all {
    resolutionStrategy.dependencySubstitution {
        substitute(module('com.wix:detox')).using(project(':detox'))
    }
}
`

function appendOnce(config, contents) {
  if (!config.modResults.contents.includes(DETOX_SOURCE_MARKER)) {
    config.modResults.contents += contents
  }
  return config
}

/**
 * Use this plugin to conditionally apply Detox plugin
 * @param {ExpoConfig} config
 * @return {ExpoConfig}
 */
module.exports = (config, properties = {}) => {
  // Only apply Detox plugin if E2E testing is enabled
  // Otherwise we'd get this error on Android, when running the app outside of the e2e environment:
  // `CLEARTEXT communication to [some host] not permitted by network security policy
  // See also https://github.com/expo/config-plugins/tree/main/packages/detox#yarn-e2eandroid-failed
  if (process.env.EXPO_PUBLIC_WALLET_STACK_E2E === 'true') {
    config = withPlugins(config, ['@config-plugins/detox'])
    config = withSettingsGradle(config, (config) => appendOnce(config, SETTINGS_GRADLE))
    return withAppBuildGradle(config, (config) => appendOnce(config, APP_BUILD_GRADLE))
  }

  // Return unmodified config if E2E testing is disabled
  return config
}
