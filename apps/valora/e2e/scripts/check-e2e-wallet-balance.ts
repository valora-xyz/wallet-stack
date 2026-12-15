import {
  E2E_TEST_FAUCET,
  E2E_TEST_WALLET,
  E2E_TEST_WALLET_SECURE_SEND,
  E2E_TEST_WALLET_SINGLE_VERIFIED_ADDRESS,
} from './consts'
import { checkBalance, getCeloTokensBalance } from './utils'
;(async () => {
  console.log(`E2E_TEST_WALLET: ${E2E_TEST_WALLET}`)
  console.table(await getCeloTokensBalance(E2E_TEST_WALLET))
  await checkBalance(E2E_TEST_WALLET)

  console.log(`E2E_TEST_WALLET_SECURE_SEND: ${E2E_TEST_WALLET_SECURE_SEND}`)
  console.table(await getCeloTokensBalance(E2E_TEST_WALLET_SECURE_SEND))
  await checkBalance(E2E_TEST_WALLET_SECURE_SEND)

  // Sends cUSD on iOS and pays its fees in cUSD
  console.log(`E2E_TEST_WALLET_SINGLE_VERIFIED: ${E2E_TEST_WALLET_SINGLE_VERIFIED_ADDRESS}`)
  console.table(await getCeloTokensBalance(E2E_TEST_WALLET_SINGLE_VERIFIED_ADDRESS))
  await checkBalance(E2E_TEST_WALLET_SINGLE_VERIFIED_ADDRESS, 1, ['cUSD'])

  console.log(`E2E_TEST_FACUET: ${E2E_TEST_FAUCET}`)
  console.table(await getCeloTokensBalance(E2E_TEST_FAUCET))
})()
