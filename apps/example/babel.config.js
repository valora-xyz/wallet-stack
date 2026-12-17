module.exports = function (api) {
  api.cache(true)
  return {
    // babel-preset-expo adds the react-native-worklets plugin (needed by Reanimated)
    presets: ['babel-preset-expo'],
  }
}
