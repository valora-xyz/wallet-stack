import { formatShortenedAddress } from 'src/account/utils'
import { TokenBalance } from 'src/tokens/slice'

/**
 * Symbol of a token for security relevant screens. The symbol of an imported token comes from its
 * contract, and a scam token can call itself "USDC", so we add the address.
 */
export function getTokenLabel(token: TokenBalance | undefined): string | undefined {
  return token?.isManuallyImported && token.address
    ? `${token.symbol} (${formatShortenedAddress(token.address)})`
    : token?.symbol
}
