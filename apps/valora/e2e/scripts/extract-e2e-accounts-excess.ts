import dotenv from 'dotenv'
import { Wallet } from 'ethers'
import { Hex } from 'viem'
import {
  E2E_TEST_FAUCET,
  E2E_TEST_WALLET_SINGLE_VERIFIED_ADDRESS,
  provider,
  TOKENS_BY_SYMBOL,
} from './consts'
import { getCeloTokensBalance, transferToken, transferTokenPayingFeeInToken } from './utils'

dotenv.config({ path: `${__dirname}/../.env` })

// This is a sink wallet which only receives funds
const e2eWalletSingleVerifiedPrivateKey = process.env['E2E_WALLET_SINGLE_VERIFIED_PRIVATE_KEY']!

// Also covers the gas fee when it is paid in the transferred token
const amountToRetain = 10
const recipientAddress = E2E_TEST_FAUCET

;(async () => {
  const singleVerifiedTokenBalance =
    (await getCeloTokensBalance(E2E_TEST_WALLET_SINGLE_VERIFIED_ADDRESS)) ?? {}
  console.log(`Initial balance for wallet at: ${E2E_TEST_WALLET_SINGLE_VERIFIED_ADDRESS}`)
  console.table(singleVerifiedTokenBalance)

  const failedTransfers: string[] = []
  for (const [tokenSymbol, tokenBalance] of Object.entries(singleVerifiedTokenBalance)) {
    const token = TOKENS_BY_SYMBOL[tokenSymbol]
    if (!token || tokenBalance <= amountToRetain) {
      continue
    }
    const amountToSend = (tokenBalance - amountToRetain).toString()
    console.log(`Transferring ${amountToSend} ${tokenSymbol} to ${recipientAddress}`)
    try {
      if (tokenSymbol === 'CELO') {
        const signer = new Wallet(e2eWalletSingleVerifiedPrivateKey, provider)
        await transferToken(token, amountToSend, recipientAddress, signer)
      } else {
        // The sink wallet holds almost no CELO, so pay gas in the token itself
        const privateKey = e2eWalletSingleVerifiedPrivateKey.startsWith('0x')
          ? e2eWalletSingleVerifiedPrivateKey
          : `0x${e2eWalletSingleVerifiedPrivateKey}`
        await transferTokenPayingFeeInToken(
          token,
          amountToSend,
          recipientAddress,
          privateKey as Hex
        )
      }
    } catch (err) {
      console.log(`Failed to transfer ${tokenSymbol}`, err)
      const reason = (err as { shortMessage?: string }).shortMessage ?? String(err)
      failedTransfers.push(`${amountToSend} ${tokenSymbol}: ${reason}`)
    }
  }

  const endingBalance = (await getCeloTokensBalance(E2E_TEST_WALLET_SINGLE_VERIFIED_ADDRESS)) ?? {}
  console.log(`Ending balance for wallet at: ${E2E_TEST_WALLET_SINGLE_VERIFIED_ADDRESS}`)
  console.table(endingBalance)

  if (failedTransfers.length) {
    // Print only the summary, not a stack trace, and fail the job
    console.error(
      [
        `Could not move the excess from ${E2E_TEST_WALLET_SINGLE_VERIFIED_ADDRESS} to the faucet ${recipientAddress}.`,
        `Wallet balance (rounded down): ${JSON.stringify(endingBalance)}`,
        `Failed transfers:`,
        ...failedTransfers.map((line) => `  ${line}`),
      ].join('\n')
    )
    process.exitCode = 1
  }
})()
