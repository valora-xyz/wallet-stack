// Wraps a Metro config (Expo's or Sentry's) with wallet-stack customizations.
function withWalletStackConfig(config) {
  // Since SDK 56, Expo replaces the global fetch with expo/fetch, which does not use the
  // React Native networking stack. Requests then lose the User-Agent that the wallet-stack
  // config plugins set natively, and the dapp list and other backends filter by it.
  // Keep the React Native fetch. Expo inlines this variable when it transforms the bundle.
  process.env.EXPO_PUBLIC_USE_RN_FETCH ??= '1'

  config.transformer.getTransformOptions = async () => ({
    transform: {
      experimentalImportSupport: false,
      // Needed otherwise we get import issues because of all the cyclic imports we currently have
      inlineRequires: true,
    },
  })

  config.resolver.assetExts = [...config.resolver.assetExts, 'txt']

  config.resolver.extraNodeModules = {
    ...config.resolver.extraNodeModules,
    // This is the crypto module we want to use moving forward (unless something better comes up).
    // It is implemented natively using OpenSSL.
    crypto: require.resolve('react-native-quick-crypto'),
    fs: require.resolve('@valora/react-native-fs'),
    stream: require.resolve('readable-stream'),
    buffer: require.resolve('@craftzdog/react-native-buffer'),
  }

  const baseResolveRequest = config.resolver.resolveRequest
  // TODO: remove this once we stop using absolute imports
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (moduleName.startsWith('src/')) {
      return context.resolveRequest(context, `wallet-stack/${moduleName}`, platform)
    }
    if (moduleName === 'locales') {
      return context.resolveRequest(context, 'wallet-stack/locales', platform)
    }
    // Resolve every viem import to its ESM build so the bundle has one viem instance.
    // By default `require('viem')` gets the CJS build, and subpaths like `viem/actions`
    // get it too: Metro reads their stub package.json (no "exports") and picks "main".
    // Two instances break `instanceof` and error-shape checks across viem.
    if (moduleName === 'viem' || moduleName.startsWith('viem/')) {
      return context.resolveRequest(
        { ...context, isESMImport: true, mainFields: ['module', ...context.mainFields] },
        moduleName,
        platform
      )
    }
    return (baseResolveRequest ?? context.resolveRequest)(context, moduleName, platform)
  }

  return config
}

module.exports = { withWalletStackConfig }
