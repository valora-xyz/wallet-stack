import BigNumber from 'bignumber.js'
import React from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, Text, View } from 'react-native'
import { formatShortenedAddress } from 'src/account/utils'
import { getSpenderName } from 'src/approvals/spenders'
import InLineNotification, { NotificationVariant } from 'src/components/InLineNotification'
import SkeletonPlaceholder from 'src/components/SkeletonPlaceholder'
import TokenDisplay, { formatValueToDisplay } from 'src/components/TokenDisplay'
import TokenIcon, { IconSize } from 'src/components/TokenIcon'
import ArrowDown from 'src/icons/ArrowDown'
import { useSelector } from 'src/redux/hooks'
import { Grant, isUnlimited } from 'src/signing/decodeGrants'
import { getTokenLabel } from 'src/signing/getTokenLabel'
import { AssetChange } from 'src/signing/simulateAssetChanges'
import { SigningPreviewData } from 'src/signing/useSigningPreview'
import { NETWORK_NAMES } from 'src/shared/conts'
import Colors from 'src/styles/colors'
import { typeScale } from 'src/styles/fonts'
import { Spacing } from 'src/styles/styles'
import { tokensByIdSelector } from 'src/tokens/selectors'
import { getTokenId } from 'src/tokens/utils'

interface Props {
  preview: SigningPreviewData
}

function toDecimalAmount(amount: bigint, decimals: number) {
  return new BigNumber(amount.toString()).shiftedBy(-decimals).absoluteValue()
}

function formatAmount(amount: bigint, decimals: number) {
  return formatValueToDisplay(toDecimalAmount(amount, decimals))
}

export default function SigningPreview({ preview }: Props) {
  const { t } = useTranslation()
  const tokensById = useSelector(tokensByIdSelector)

  const {
    isLoading,
    networkId,
    isOtherNetwork,
    grants,
    isUnreadable,
    simulation,
    isUnavailable,
    hasPersonalWalletSpender,
  } = preview
  const newGrants = grants.filter(({ isRevoke }) => !isRevoke)
  const hasUnlimitedGrant = newGrants.some(
    ({ type, amount }) => type === 'collection' || (type === 'token' && isUnlimited(amount))
  )

  const getChangeText = ({ type, id, address, amount }: AssetChange) => {
    const absoluteAmount = amount < BigInt(0) ? -amount : amount
    const shortAddress = address ? formatShortenedAddress(address) : ''
    if (type === 'nft') {
      return t('signingPreview.nft', { count: Number(absoluteAmount), address: shortAddress })
    }
    const token = tokensById[id]
    return token
      ? t('tokenAmount', {
          tokenAmount: formatAmount(amount, token.decimals),
          tokenSymbol: getTokenLabel(token),
        })
      : t('signingPreview.unknownToken', { address: shortAddress })
  }

  const getGrantText = ({ type, contract, spender: spenderAddress, amount, isRevoke }: Grant) => {
    const spender =
      (networkId && getSpenderName(networkId, spenderAddress)) ??
      formatShortenedAddress(spenderAddress)
    if (type === 'collection') {
      const asset = formatShortenedAddress(contract)
      return isRevoke
        ? t('signingPreview.revoke', { spender, asset })
        : t('signingPreview.grantCollection', { spender, asset })
    }
    if (type === 'nft') {
      return t('signingPreview.grantNft', { spender, asset: formatShortenedAddress(contract) })
    }
    const token = networkId && tokensById[getTokenId(networkId, contract)]
    const asset =
      getTokenLabel(token) ??
      t('signingPreview.unknownToken', { address: formatShortenedAddress(contract) })
    if (isRevoke) {
      return t('signingPreview.revoke', { spender, asset })
    }
    if (amount === undefined || isUnlimited(amount)) {
      return t('signingPreview.grantUnlimited', { spender, asset })
    }
    return token
      ? t('signingPreview.grantLimited', {
          spender,
          asset,
          amount: formatAmount(amount, token.decimals),
        })
      : t('signingPreview.grantLimitedUnknownAmount', { spender, asset })
  }

  const renderChanges = (label: string, items: AssetChange[], testID: string) =>
    items.length > 0 && (
      <View testID={testID}>
        <Text style={styles.label}>{label}</Text>
        {items.map((change, i) => {
          const token = change.type === 'token' ? tokensById[change.id] : undefined
          const isIncoming = change.amount > BigInt(0)
          // A scam can send a worthless token, so only tokens that we list look like a gain
          const isListedGain = isIncoming && !!token && !token.isManuallyImported
          return (
            <View key={i} style={styles.row}>
              <TokenIcon token={token ?? {}} size={IconSize.LARGE} />
              <View style={styles.rowText}>
                <Text style={[styles.amount, isListedGain && styles.gain]}>
                  {token && (isIncoming ? '+' : '-')}
                  {getChangeText(change)}
                </Text>
                {token && (
                  <TokenDisplay
                    style={styles.fiat}
                    amount={toDecimalAmount(change.amount, token.decimals)}
                    tokenId={token.tokenId}
                    errorFallback=""
                  />
                )}
              </View>
            </View>
          )
        })}
      </View>
    )

  const renderWarning = (
    name:
      | 'personalWalletWarning'
      | 'unlimitedWarning'
      | 'revertWarning'
      | 'unavailableWarning'
      | 'unreadableWarning',
    variant = NotificationVariant.Warning
  ) => (
    <InLineNotification
      variant={variant}
      title={t(`signingPreview.${name}.title`)}
      description={t(`signingPreview.${name}.description`)}
      style={styles.section}
      testID={`SigningPreview/${name}`}
    />
  )

  const changes = simulation?.status === 'success' ? simulation.changes : []
  const outgoing = changes.filter(({ amount }) => amount < BigInt(0))
  const incoming = changes.filter(({ amount }) => amount > BigInt(0))

  return (
    <View testID="SigningPreview">
      {hasPersonalWalletSpender &&
        renderWarning('personalWalletWarning', NotificationVariant.Error)}
      {isLoading && (
        <View style={[styles.card, styles.section]} testID="SigningPreview/Loading">
          <SkeletonPlaceholder>
            <View style={styles.loader} />
          </SkeletonPlaceholder>
        </View>
      )}
      {changes.length > 0 && (
        <View style={[styles.card, styles.section]}>
          {renderChanges(t('signingPreview.youSend'), outgoing, 'SigningPreview/Send')}
          {outgoing.length > 0 && incoming.length > 0 && (
            <View style={styles.divider}>
              <View style={styles.dividerLine} />
              <View style={styles.dividerIcon}>
                <ArrowDown color={Colors.contentSecondary} />
              </View>
              <View style={styles.dividerLine} />
            </View>
          )}
          {renderChanges(t('signingPreview.youReceive'), incoming, 'SigningPreview/Receive')}
        </View>
      )}
      {grants.length > 0 && (
        <View style={[styles.card, styles.section]} testID="SigningPreview/Approvals">
          <Text style={styles.label}>{t('signingPreview.approvals')}</Text>
          {grants.map((grant, i) => (
            <View key={i} style={styles.row}>
              <TokenIcon
                token={(networkId && tokensById[getTokenId(networkId, grant.contract)]) || {}}
                size={IconSize.LARGE}
              />
              <Text style={styles.grant}>{getGrantText(grant)}</Text>
            </View>
          ))}
        </View>
      )}
      {simulation?.status === 'success' && !changes.length && !grants.length && (
        <Text style={[styles.card, styles.section, styles.noChanges]}>
          {t('signingPreview.noChanges')}
        </Text>
      )}
      {isOtherNetwork && networkId && (
        <InLineNotification
          variant={NotificationVariant.Warning}
          title={t('signingPreview.otherNetworkWarning.title')}
          description={t('signingPreview.otherNetworkWarning.description', {
            networkName: NETWORK_NAMES[networkId],
          })}
          style={styles.section}
          testID="SigningPreview/otherNetworkWarning"
        />
      )}
      {hasUnlimitedGrant && renderWarning('unlimitedWarning')}
      {simulation?.status === 'reverted' && renderWarning('revertWarning')}
      {isUnavailable && renderWarning('unavailableWarning')}
      {isUnreadable && renderWarning('unreadableWarning')}
    </View>
  )
}

const styles = StyleSheet.create({
  section: {
    marginBottom: Spacing.Regular16,
  },
  card: {
    padding: Spacing.Regular16,
    borderWidth: 1,
    borderColor: Colors.borderPrimary,
    borderRadius: Spacing.Regular16,
  },
  label: {
    ...typeScale.labelXSmall,
    color: Colors.contentSecondary,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.Small12,
    marginTop: Spacing.Small12,
  },
  rowText: {
    flex: 1,
  },
  amount: {
    ...typeScale.labelSemiBoldLarge,
  },
  gain: {
    color: Colors.successPrimary,
  },
  fiat: {
    ...typeScale.bodySmall,
    color: Colors.contentSecondary,
  },
  grant: {
    ...typeScale.labelSemiBoldSmall,
    flex: 1,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: Spacing.Smallest8,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: Colors.borderPrimary,
  },
  dividerIcon: {
    padding: Spacing.Tiny4,
    borderWidth: 1,
    borderColor: Colors.borderPrimary,
    borderRadius: 100,
  },
  noChanges: {
    ...typeScale.bodySmall,
  },
  loader: {
    height: 40,
    width: 200,
  },
})
