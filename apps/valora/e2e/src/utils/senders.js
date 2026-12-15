import {
  DEFAULT_RECIPIENT_ADDRESS,
  WALLET_ADDRESS,
  WALLET_MULTIPLE_VERIFIED_ADDRESS,
  WALLET_SINGLE_VERIFIED_ADDRESS,
} from './consts'

const WALLETS = {
  main: { address: WALLET_ADDRESS, mnemonicEnv: 'E2E_WALLET_MNEMONIC' },
  // Also the secure send wallet that the funding job refills
  multipleVerified: {
    address: WALLET_MULTIPLE_VERIFIED_ADDRESS,
    mnemonicEnv: 'E2E_WALLET_MULTIPLE_VERIFIED_MNEMONIC',
  },
  singleVerified: {
    address: WALLET_SINGLE_VERIFIED_ADDRESS,
    mnemonicEnv: 'E2E_WALLET_SINGLE_VERIFIED_MNEMONIC',
  },
  // Also the faucet of the funding job
  defaultRecipient: {
    address: DEFAULT_RECIPIENT_ADDRESS,
    mnemonicEnv: 'E2E_DEFAULT_RECIPIENT_MNEMONIC',
  },
}

// The sending wallet of each spec that sends mainnet transactions. iOS and Android run their test
// groups at the same time, so a wallet sends from one group on one platform only. Otherwise two
// transactions could get the same nonce. Keep this in sync with the groups in e2e-ios.yml and
// e2e-android.yml.
const SENDERS = {
  // Sends to the phone number of singleVerified and to defaultRecipient
  Send: { ios: 'multipleVerified', android: 'main' },
  // Sends to defaultRecipient
  DeepLinkSend: { ios: 'singleVerified', android: 'main' },
  // Sends to itself
  WalletConnect: { ios: 'multipleVerified', android: 'defaultRecipient' },
  // Sends to the phone number of multipleVerified
  SelectRecipientAddress: { ios: 'singleVerified', android: 'main' },
}

/**
 * @param {keyof SENDERS} spec
 * @returns {{ address: string, mnemonic: string }} The wallet that the spec sends from on this platform
 */
export function getSender(spec) {
  const { address, mnemonicEnv } = WALLETS[SENDERS[spec][device.getPlatform()]]
  return { address, mnemonic: process.env[mnemonicEnv] }
}
