import BigNumber from 'bignumber.js'
import React from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, Text, View } from 'react-native'
import { formatShortenedAddress } from 'src/account/utils'
import { getSpenderName } from 'src/approvals/spenders'
import InLineNotification, { NotificationVariant } from 'src/components/InLineNotification'
import SkeletonPlaceholder from 'src/components/SkeletonPlaceholder'
import { formatValueToDisplay } from 'src/components/TokenDisplay'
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

function formatAmount(amount: bigint, decimals: number) {
  return formatValueToDisplay(new BigNumber(amount.toString()).shiftedBy(-decimals))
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
          tokenAmount: formatAmount(absoluteAmount, token.decimals),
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

  const renderSection = (label: string, lines: string[], testID: string) =>
    lines.length > 0 && (
      <View style={styles.section} testID={testID}>
        <Text style={styles.label}>{label}</Text>
        {lines.map((line, i) => (
          <Text key={i} style={styles.line}>
            {line}
          </Text>
        ))}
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

  return (
    <View testID="SigningPreview">
      {renderSection(
        t('signingPreview.youSend'),
        changes.filter(({ amount }) => amount < BigInt(0)).map(getChangeText),
        'SigningPreview/Send'
      )}
      {renderSection(
        t('signingPreview.youReceive'),
        changes.filter(({ amount }) => amount > BigInt(0)).map(getChangeText),
        'SigningPreview/Receive'
      )}
      {renderSection(
        t('signingPreview.approvals'),
        grants.map(getGrantText),
        'SigningPreview/Approvals'
      )}
      {simulation?.status === 'success' && !changes.length && !grants.length && (
        <Text style={[styles.line, styles.section]}>{t('signingPreview.noChanges')}</Text>
      )}
      {isLoading && (
        <View style={styles.section} testID="SigningPreview/Loading">
          <SkeletonPlaceholder>
            <View style={styles.loader} />
          </SkeletonPlaceholder>
        </View>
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
      {hasPersonalWalletSpender &&
        renderWarning('personalWalletWarning', NotificationVariant.Error)}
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
  label: {
    ...typeScale.labelXSmall,
    color: Colors.contentSecondary,
    marginBottom: Spacing.Tiny4,
  },
  line: {
    ...typeScale.labelSemiBoldSmall,
  },
  loader: {
    height: 20,
    width: 200,
  },
})
