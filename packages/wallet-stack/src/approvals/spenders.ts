import { NetworkId } from 'src/transactions/types'
import { Address } from 'viem'

// Contracts deployed at the same address on every network we support
const SHARED_SPENDERS: Record<Address, string | null> = {
  '0x000000000022d473030f116ddee9f6b43ac78ba3': 'Uniswap Permit2',
  '0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae': 'LI.FI',
  '0xce16f69375520ab01377ce7b88f5ba8c48f8d666': 'Squid',
}

// The contracts that most wallets on Celo gave token access to, from on-chain approval events in
// December 2026. Used where nodes can't search the whole history for approvals.
// ponytail: static list goes stale and misses rare spenders, replace with an indexer endpoint
const CELO_SPENDERS: Record<Address, string | null> = {
  ...SHARED_SPENDERS,
  '0xeb504b0dac78e9adad920a8cfc9496d4e3f4f9dd': null,
  '0x5615cdab10dc425a742d643d949a7f474c01abc4': 'Uniswap',
  '0x48089fbd48576390bfd68d106d21715200e0207f': null,
  '0x5567954cd026cebfe486062cb75848e0f1c12e58': null,
  '0x39e66ee6b2ddaf4defded3038e0162180dbef340': 'Myriad',
  '0x31bf6609dc9aefcafb5d6e5fa4773e0b1bf61a01': null,
  '0x440933053fb430cabf8152f59f5967ce0feb5f15': null,
  '0x88de45906d4f5a57315c133620cfa484cb297541': 'GoodDollar',
  '0xf418217e3f81092ef44b81c5c8336e6a6fdb0e4b': 'Paycrest',
  '0x261565422e8ec1340f84d3adadbf4ad5fc7d5131': null,
  '0xbad4711d689329e315be3e7c1c64cf652868c56c': 'Kiln',
  '0x88a59c58ca70df6971f9499f6117a2ba41653e3e': null,
  '0xd8287809e0d68e7e50d0d962f11eb72150f48d39': null,
  '0x5548ec3aa02dcbce85cdc6ad37d61613019d92f8': null,
  '0x8fdfcfeec83a45f61467378a8135f59248da088f': null,
  '0x8388ddfd12da76ada04bcf38de85f861fa3fee54': null,
  '0xe3d8bd6aed4f159bc8000a9cd47cffdb95f96121': 'Ubeswap',
  '0xa9aa0a64769cbed4d3b1ceb4df01cde915c235b3': null,
  '0x6f874c978f406b4752ceac1f4b9936845e4902af': null,
  '0x2af88995303b5e02b705a904e478729cd9abc319': null,
  '0x69460570c93f9de5e2edbc3052bf10125f0ca22d': 'Rango',
  '0x69c9faf5c9b3a9227c2e1e5312a261103b99933f': null,
  '0x02e5be68d46dac0b524905bff209cf47ee6db2a9': null,
  '0x4c363649d45d93a39aa2e72cb1beae5e25c63e88': 'Valora',
  '0xc08c00491fb02c61299ee2951379ae5e5c3a8774': null,
  '0x3e59a31363e2ad014dcbc521c4a0d5757d9f3402': 'Aave',
  '0x4cd00e387622c35bddb9b4c962c136462338bc31': 'Relay',
}

function getSpenders(networkId: NetworkId) {
  return networkId === NetworkId['celo-mainnet'] ? CELO_SPENDERS : SHARED_SPENDERS
}

export function getCommonSpenders(networkId: NetworkId) {
  return Object.keys(getSpenders(networkId)) as Address[]
}

export function getSpenderName(networkId: NetworkId, spender: Address): string | null {
  return getSpenders(networkId)[spender.toLowerCase() as Address] ?? null
}
