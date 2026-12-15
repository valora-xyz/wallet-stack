import { ChainId, deadlineFromMinutes, Mento } from '@mento-protocol/mento-sdk'
import dotenv from 'dotenv'
import { Wallet } from 'ethers'
import { Address, parseUnits } from 'viem'
import {
  CEUR,
  CUSD,
  E2E_TEST_FAUCET,
  E2E_TEST_WALLET,
  E2E_TEST_WALLET_SECURE_SEND,
  E2E_TEST_WALLET_SINGLE_VERIFIED_ADDRESS,
  provider,
  REFILL_TOKENS,
  TOKENS_BY_SYMBOL,
} from './consts'
import { checkBalance, getCeloTokensBalance, transferToken } from './utils'

dotenv.config({ path: `${__dirname}/../.env` })

const valoraTestFaucetSecret = process.env['E2E_TEST_FAUCET_SECRET']!

const AMOUNT_TO_SEND = 6
const MIN_WALLET_BALANCE = 20
// Keep some CELO in the faucet to pay gas
const FAUCET_CELO_GAS_RESERVE = 1
// Skip tiny swaps that only burn gas
const MIN_REBALANCE_DIFFERENCE = 2
// The single verified wallet sends cUSD in DeepLinkSend and SelectRecipientAddress on iOS. It
// needs some CELO too: the app estimates gas with CELO fees first, and the node rejects that
// estimate when the CELO balance is too low. Keep it below the 10 of each token that
// extract-e2e-accounts-excess.ts leaves in it. Balances are rounded down to whole tokens.
const SINGLE_VERIFIED_REFILLS = [
  { symbol: 'cUSD', minBalance: 3, amount: 6 },
  { symbol: 'CELO', minBalance: 1, amount: 1 },
]

// Mento has no CELO pools anymore (CELO/USDm and CELO/EURm are gone from the
// broker and Mento v3 has no CELO pool), so only cUSD (USDm) and cEUR (EURm)
// can be rebalanced. CELO must be topped up by hand.
async function rebalanceStables(signer: Wallet, balances: Record<string, number>) {
  const difference = balances.cUSD - balances.cEUR
  if (Math.abs(difference) < MIN_REBALANCE_DIFFERENCE) {
    return
  }
  const [sellToken, buyToken] = difference > 0 ? [CUSD, CEUR] : [CEUR, CUSD]
  const sellAmount = Math.abs(difference) / 2
  console.log(`Selling ${sellAmount} ${sellToken.symbol} for ${buyToken.symbol}`)

  const mento = await Mento.create(ChainId.CELO, provider.connection.url)
  const { approval, swap } = await mento.swap.buildSwapTransaction(
    sellToken.address,
    buyToken.address,
    parseUnits(sellAmount.toString(), sellToken.decimals),
    E2E_TEST_FAUCET,
    E2E_TEST_FAUCET,
    { slippageTolerance: 1, deadline: deadlineFromMinutes(5) }
  )
  for (const params of approval ? [approval, swap.params] : [swap.params]) {
    const receipt = await (await signer.sendTransaction(params)).wait()
    console.log(`Tx ${receipt.transactionHash} status ${receipt.status}`)
    if (receipt.status !== 1) {
      throw new Error(`Tx reverted: ${receipt.transactionHash}`)
    }
  }
}

;(async () => {
  const walletsToBeFunded: Address[] = [E2E_TEST_WALLET, E2E_TEST_WALLET_SECURE_SEND]
  const walletBalances = await Promise.all(walletsToBeFunded.map(getCeloTokensBalance))
  for (let i = 0; i < walletsToBeFunded.length; i++) {
    console.log(`Initial balance for wallet at: ${walletsToBeFunded[i]}`)
    console.table(walletBalances[i])
  }

  const initialFaucetBalances = (await getCeloTokensBalance(E2E_TEST_FAUCET)) ?? {}
  console.log(`Initial balance for faucet at: ${E2E_TEST_FAUCET}:`)
  console.table(initialFaucetBalances)

  // Connect Valora E2E Test Faucet - Private Key Stored in GitHub Secrets
  const signer = new Wallet(valoraTestFaucetSecret, provider)

  try {
    await rebalanceStables(signer, initialFaucetBalances)
  } catch (err) {
    console.log('Failed to rebalance cUSD and cEUR, continuing without it', err)
  }

  const faucetBalances = (await getCeloTokensBalance(E2E_TEST_FAUCET)) ?? {}
  const neededBySymbol: Record<string, number> = {}
  const failedTransfers: string[] = []

  for (let i = 0; i < walletsToBeFunded.length; i++) {
    const walletAddress = walletsToBeFunded[i]
    const walletBalance = walletBalances[i]
    for (const tokenSymbol of REFILL_TOKENS) {
      if (!walletBalance || walletBalance[tokenSymbol] >= MIN_WALLET_BALANCE) {
        continue
      }
      neededBySymbol[tokenSymbol] = (neededBySymbol[tokenSymbol] ?? 0) + AMOUNT_TO_SEND
      const reserve = tokenSymbol === 'CELO' ? FAUCET_CELO_GAS_RESERVE : 0
      if (faucetBalances[tokenSymbol] - reserve < AMOUNT_TO_SEND) {
        failedTransfers.push(`${AMOUNT_TO_SEND} ${tokenSymbol} to ${walletAddress}: faucet too low`)
        continue
      }
      try {
        console.log(`Sending ${AMOUNT_TO_SEND} ${tokenSymbol} to ${walletAddress}`)
        await transferToken(
          TOKENS_BY_SYMBOL[tokenSymbol],
          AMOUNT_TO_SEND.toString(),
          walletAddress,
          signer
        )
        faucetBalances[tokenSymbol] -= AMOUNT_TO_SEND
      } catch (err) {
        console.log(`Failed to send ${tokenSymbol} to ${walletAddress}`, err)
        failedTransfers.push(`${AMOUNT_TO_SEND} ${tokenSymbol} to ${walletAddress}: ${err}`)
      }
    }
  }

  const singleVerifiedBalances =
    (await getCeloTokensBalance(E2E_TEST_WALLET_SINGLE_VERIFIED_ADDRESS)) ?? {}
  for (const { symbol, minBalance, amount } of SINGLE_VERIFIED_REFILLS) {
    if (!(singleVerifiedBalances[symbol] < minBalance)) {
      continue
    }
    neededBySymbol[symbol] = (neededBySymbol[symbol] ?? 0) + amount
    const transfer = `${amount} ${symbol} to ${E2E_TEST_WALLET_SINGLE_VERIFIED_ADDRESS}`
    const reserve = symbol === 'CELO' ? FAUCET_CELO_GAS_RESERVE : 0
    if (faucetBalances[symbol] - reserve < amount) {
      failedTransfers.push(`${transfer}: faucet too low`)
      continue
    }
    try {
      console.log(`Sending ${transfer}`)
      await transferToken(
        TOKENS_BY_SYMBOL[symbol],
        amount.toString(),
        E2E_TEST_WALLET_SINGLE_VERIFIED_ADDRESS,
        signer
      )
      faucetBalances[symbol] -= amount
    } catch (err) {
      console.log(`Failed to send ${transfer}`, err)
      failedTransfers.push(`${transfer}: ${err}`)
    }
  }
  console.log('Finished funding wallets.')

  // Log Balances
  console.log('E2E Test Account:', E2E_TEST_WALLET)
  console.table(await getCeloTokensBalance(E2E_TEST_WALLET))
  console.log('E2E Test Account Secure Send:', E2E_TEST_WALLET_SECURE_SEND)
  console.table(await getCeloTokensBalance(E2E_TEST_WALLET_SECURE_SEND))
  console.log('Valora Test Faucet:', E2E_TEST_FAUCET)
  console.table(await getCeloTokensBalance(E2E_TEST_FAUCET))

  const balanceErrors: string[] = []
  for (const walletAddress of walletsToBeFunded) {
    try {
      await checkBalance(walletAddress)
    } catch (err) {
      balanceErrors.push(err instanceof Error ? err.message : String(err))
    }
  }

  if (failedTransfers.length || balanceErrors.length) {
    const faucetSummary = REFILL_TOKENS.map(
      (symbol) =>
        `  ${symbol}: has ${initialFaucetBalances[symbol]}, needed ${neededBySymbol[symbol] ?? 0} this run`
    ).join('\n')
    throw new Error(
      [
        `Could not fund the e2e wallets. Top up the faucet ${E2E_TEST_FAUCET} by hand.`,
        `Faucet balance at start of run (rounded down) and amount needed:`,
        faucetSummary,
        `Failed transfers:`,
        ...failedTransfers.map((line) => `  ${line}`),
        `Wallet checks:`,
        ...balanceErrors.map((line) => `  ${line}`),
      ].join('\n')
    )
  }
})()
