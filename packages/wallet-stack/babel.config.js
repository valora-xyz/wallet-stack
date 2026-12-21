module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    'react-native-worklets/plugin',
    // NOTE: Worklets plugin has to be listed last.
  ],
}
