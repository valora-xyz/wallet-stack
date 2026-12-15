import { Contract, providers, utils, Wallet } from 'ethers'
import {
  Address,
  createPublicClient,
  createWalletClient,
  erc20Abi,
  Hex,
  http,
  parseUnits,
  publicActions,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { celo } from 'viem/chains'
import { E2E_TEST_NFT_API_URL, NETWORK_IDS_TO_VIEM_CHAINS, REFILL_TOKENS } from './consts'
import { Token } from './types'

export async function checkBalance(
  address: Address,
  // A full e2e run uses a small fraction of 1 CELO in gas and sends amounts of 0.01.
  // The old default of 10 blocked runs while the wallets still had 9 CELO.
  minBalance = 2,
  tokenSymbols: string[] = REFILL_TOKENS
) {
  const balance = (await getCeloTokensBalance(address)) ?? {}
  for (const [tokenSymbol, tokenBalance] of Object.entries(balance)) {
    if (tokenSymbols.includes(tokenSymbol) && tokenBalance < minBalance) {
      throw new Error(
        `${tokenSymbol} balance of ${address} is ${tokenBalance}, below ${minBalance}. Please refill from the faucet or run ./fund-e2e-accounts.ts if a Valora Dev.`
      )
    }
  }
}

export async function getCeloTokensBalance(walletAddress: Address) {
  try {
    const supportedTokenAddresses: Address[] = [
      '0x765de816845861e75a25fca122bb6898b8b1282a',
      '0xd8763cba276a3738e6de85b4b3bf5fded6d6ca73',
      '0x471ece3750da237f93b8e339c536989b8978a438',
      '0xe8537a3d056da446677b9e9d6c5db704eaab4787',
    ] // cUSD, cEUR, CELO, cREAL
    const supportedTokenSymbols: string[] = ['cUSD', 'cEUR', 'CELO', 'cREAL']

    const celoClient = createPublicClient({
      chain: celo,
      transport: http(),
    })

    const results = await celoClient.multicall({
      contracts: supportedTokenAddresses.map((tokenAddress) => ({
        address: tokenAddress as Address,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [walletAddress],
      })),
      allowFailure: false,
    })

    const balances: Record<string, number> = {}
    results.forEach((result, index) => {
      balances[supportedTokenSymbols[index]] = Number(BigInt(result) / BigInt(10 ** 18))
    })
    return balances
  } catch (err) {
    console.log(err)
  }
}

export async function transferToken(
  token: Token,
  amount: string, // in decimal
  to: string,
  signer: Wallet
): Promise<providers.TransactionReceipt> {
  const abi = ['function transfer(address to, uint256 value) returns (bool)']
  const contract = new Contract(token.address, abi, signer)

  const amountInSmallestUnit = utils.parseUnits(amount, token.decimals)
  const txObj = await contract.populateTransaction.transfer(to, amountInSmallestUnit)
  // Estimate gas without fee fields. With them, the node first takes gas * fee from
  // the sender's CELO, so a CELO transfer close to the balance fails estimation.
  const gasLimit = await signer.provider.estimateGas(txObj)
  const tx = await signer.sendTransaction({ ...txObj, gasLimit })
  const receipt = await tx.wait()
  console.log(`Received transfer tx hash ${receipt.transactionHash} with status ${receipt.status}`)

  if (receipt.status !== 1) {
    throw new Error(`Transfer reverted. Tx hash: ${receipt.transactionHash}`)
  }

  return receipt
}

// Pays gas in the transferred token (Celo fee currency), so the sender needs no CELO.
// Works only for tokens that are fee currencies by their own address (cUSD, cEUR),
// not for tokens that need an adapter (USDC, USDT). The sender must keep some of the
// token on top of `amount` to cover the fee.
export async function transferTokenPayingFeeInToken(
  token: Token,
  amount: string, // in decimal
  to: Address,
  privateKey: Hex
) {
  const client = createWalletClient({
    account: privateKeyToAccount(privateKey),
    chain: celo,
    transport: http(),
  }).extend(publicActions)

  const hash = await client.writeContract({
    address: token.address as Address,
    abi: erc20Abi,
    functionName: 'transfer',
    args: [to, parseUnits(amount, token.decimals)],
    feeCurrency: token.address as Address,
  })
  const receipt = await client.waitForTransactionReceipt({ hash })
  console.log(`Received transfer tx hash ${hash} with status ${receipt.status}`)

  if (receipt.status !== 'success') {
    throw new Error(`Transfer reverted. Tx hash: ${hash}`)
  }
}

export async function wipe1155AssetsForAddress(address: string): Promise<void> {
  const BURN_ADDRESS: Address = '0x000000000000000000000000000000000000dEaD'

  const account = privateKeyToAccount(process.env.E2E_WALLET_PRIVATE_KEY as Hex)

  const erc1155Abi = [
    {
      inputs: [
        { internalType: 'address', name: 'from', type: 'address' },
        { internalType: 'address', name: 'to', type: 'address' },
        { internalType: 'uint256', name: 'id', type: 'uint256' },
        { internalType: 'uint256', name: 'amount', type: 'uint256' },
        { internalType: 'bytes', name: 'data', type: 'bytes' },
      ],
      name: 'safeTransferFrom',
      outputs: [],
      stateMutability: 'nonpayable',
      type: 'function',
    },
  ]

  for (const [networkId, chain] of Object.entries(NETWORK_IDS_TO_VIEM_CHAINS)) {
    try {
      const response = await fetch(
        `${E2E_TEST_NFT_API_URL}?address=${address}&networkId=${networkId}`
      )
      const { result } = (await response.json()) as {
        result: { contractAddress: Hex; tokenId: string }[]
      }

      if (result.length) {
        console.log(`Processing ${result.length} ERC-1155 NFTs for ${networkId}`)
      }

      const client = createWalletClient({
        account,
        chain,
        transport: http(),
      }).extend(publicActions)

      for (const { contractAddress, tokenId } of result) {
        const { request } = await client.simulateContract({
          address: contractAddress,
          abi: erc1155Abi,
          functionName: 'safeTransferFrom',
          args: [
            account.address,
            BURN_ADDRESS,
            BigInt(tokenId),
            BigInt(1), // amount
            '0x', // empty data
          ],
        })
        const hash = await client.writeContract(request)
        await client.waitForTransactionReceipt({ hash })
      }
    } catch (error) {
      console.error(`Error wiping NFTs for ${networkId}:`, error)
    }
  }
}
