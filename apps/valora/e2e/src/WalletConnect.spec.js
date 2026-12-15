import WalletConnect from './usecases/WalletConnect'
import { getSender } from './utils/senders'
import { quickOnboarding } from './utils/utils'

describe('Given Dapp Connection', () => {
  beforeAll(async () => {
    await quickOnboarding({ mnemonic: getSender('WalletConnect').mnemonic })
  })

  describe('When WalletConnect', WalletConnect)
})
