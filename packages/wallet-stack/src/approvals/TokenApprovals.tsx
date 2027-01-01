import BigNumber from 'bignumber.js'
import React, { useRef, useState } from 'react'
import { useAsync, useAsyncCallback } from 'react-async-hook'
import { useTranslation } from 'react-i18next'
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { formatShortenedAddress } from 'src/account/utils'
import { showMessage } from 'src/alert/actions'
import AppAnalytics from 'src/analytics/AppAnalytics'
import { SettingsEvents } from 'src/analytics/Events'
import {
  Approval,
  fetchApprovals,
  getApprovalKey,
  getRevokeTransaction,
} from 'src/approvals/fetchApprovals'
import { getSpenderName } from 'src/approvals/spenders'
import BottomSheet, { BottomSheetModalRefType } from 'src/components/BottomSheet'
import Button, { BtnSizes } from 'src/components/Button'
import InLineNotification, { NotificationVariant } from 'src/components/InLineNotification'
import { formatValueToDisplay } from 'src/components/TokenDisplay'
import TokenIcon, { IconSize } from 'src/components/TokenIcon'
import Touchable from 'src/components/Touchable'
import { CANCELLED_PIN_INPUT } from 'src/pincode/authentication'
import { prepareTransactions } from 'src/public/prepareTransactions'
import { sendTransactions } from 'src/public/sendTransactions'
import type { NetworkId as PublicNetworkId } from 'src/public/types'
import { useDispatch, useSelector } from 'src/redux/hooks'
import { NETWORK_NAMES } from 'src/shared/conts'
import { isUnlimited } from 'src/signing/decodeGrants'
import { getTokenLabel } from 'src/signing/getTokenLabel'
import Colors from 'src/styles/colors'
import { typeScale } from 'src/styles/fonts'
import { Spacing } from 'src/styles/styles'
import variables from 'src/styles/variables'
import { tokensByIdSelector } from 'src/tokens/selectors'
import { getTokenId } from 'src/tokens/utils'
import { Network, NetworkId } from 'src/transactions/types'
import Logger from 'src/utils/Logger'
import { publicClient } from 'src/viem'
import { getSerializablePreparedTransactions } from 'src/viem/preparedTransactionSerialization'
import EstimatedNetworkFee from 'src/walletConnect/screens/EstimatedNetworkFee'
import networkConfig, { networkIdToNetwork } from 'src/web3/networkConfig'
import { walletAddressSelector } from 'src/web3/selectors'
import { getSupportedNetworkIds } from 'src/web3/utils'
import { Address } from 'viem'

const TAG = 'approvals/TokenApprovals'

function getNetworkNames(networkIds: NetworkId[]) {
  return networkIds.map((networkId) => NETWORK_NAMES[networkId]).join(', ')
}

function isUnlimitedApproval({ type, amount }: Approval) {
  return type === 'collection' || isUnlimited(amount)
}

export default function TokenApprovals() {
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const insets = useSafeAreaInsets()
  const walletAddress = useSelector(walletAddressSelector)
  const tokensById = useSelector(tokensByIdSelector)

  const revokeSheetRef = useRef<BottomSheetModalRefType>(null)
  const [selected, setSelected] = useState<Approval | null>(null)

  const asyncApprovals = useAsync(
    async () => {
      if (!walletAddress) {
        throw new Error('Wallet address not found')
      }
      const tokenAddresses = Object.values(tokensById).reduce<
        Partial<Record<NetworkId, Address[]>>
      >((acc, token) => {
        // CELO has no address in some token lists, but apps use it as an ERC-20 token
        const address =
          token?.address ??
          (token?.isNative && networkIdToNetwork[token.networkId] === Network.Celo
            ? networkConfig.celoTokenAddress
            : null)
        return token && address
          ? {
              ...acc,
              [token.networkId]: [
                ...(acc[token.networkId] ?? []),
                address.toLowerCase() as Address,
              ],
            }
          : acc
      }, {})
      return fetchApprovals(walletAddress as Address, tokenAddresses, getSupportedNetworkIds())
    },
    [walletAddress],
    {
      // Keep the list on the screen while it refreshes
      setLoading: (state) => ({ ...state, loading: true }),
      onError: (error) => Logger.error(TAG, 'Failed to fetch approvals', error),
    }
  )

  const asyncPrepare = useAsyncCallback(
    async (approval: Approval) =>
      prepareTransactions({
        networkId: approval.networkId as PublicNetworkId,
        transactionRequests: [getRevokeTransaction(approval)],
      }),
    { onError: (error) => Logger.error(TAG, 'Failed to prepare revoke', error) }
  )

  const asyncRevoke = useAsyncCallback(
    async (approval: Approval) => {
      if (asyncPrepare.result?.type !== 'possible') {
        throw new Error('Revoke transaction is not ready')
      }
      const { networkId, contract, spender } = approval
      AppAnalytics.track(SettingsEvents.settings_token_approval_revoke, {
        networkId,
        contract,
        spender,
      })
      const [hash] = await sendTransactions(asyncPrepare.result)
      const { status } = await publicClient[
        networkIdToNetwork[networkId]
      ].waitForTransactionReceipt({ hash })
      if (status !== 'success') {
        throw new Error(`Revoke transaction ${hash} reverted`)
      }
    },
    {
      onSuccess: () => {
        dispatch(showMessage(t('tokenApprovals.revokeSuccess')))
        void asyncApprovals.execute(walletAddress)
      },
      onError: (error) => {
        if ((error as unknown) !== CANCELLED_PIN_INPUT) {
          Logger.error(TAG, 'Failed to revoke approval', error)
        }
      },
    }
  )

  const getAssetName = ({ type, networkId, contract }: Approval) =>
    (type === 'token' && getTokenLabel(tokensById[getTokenId(networkId, contract)])) ||
    formatShortenedAddress(contract)

  const getSpender = ({ networkId, spender }: Approval) =>
    getSpenderName(networkId, spender) ?? formatShortenedAddress(spender)

  const getAmountText = ({ type, networkId, contract, amount }: Approval) => {
    if (type === 'collection') {
      return t('tokenApprovals.collection')
    }
    if (amount === undefined || isUnlimited(amount)) {
      return t('tokenApprovals.unlimited')
    }
    const token = tokensById[getTokenId(networkId, contract)]
    return token
      ? formatValueToDisplay(new BigNumber(amount.toString()).shiftedBy(-token.decimals))
      : t('tokenApprovals.limited')
  }

  const onPressApproval = (approval: Approval) => () => {
    asyncRevoke.reset()
    setSelected(approval)
    revokeSheetRef.current?.snapToIndex(0)
    // Errors are shown in the bottom sheet
    asyncPrepare.execute(approval).catch(() => undefined)
  }

  const onPressRevoke = () => {
    if (selected) {
      // The PIN pad opens below bottom sheets
      revokeSheetRef.current?.close()
      asyncRevoke.execute(selected).catch(() => undefined)
    }
  }

  const {
    approvals = [],
    incompleteNetworkIds = [],
    failedNetworkIds = [],
  } = asyncApprovals.result ?? {}
  const missingNetworkIds = asyncApprovals.error ? getSupportedNetworkIds() : failedNetworkIds
  const isIncomplete = incompleteNetworkIds.length > 0 || missingNetworkIds.length > 0

  const prepared = asyncPrepare.result
  const hasRevokeError =
    !!asyncRevoke.error && (asyncRevoke.error as unknown) !== CANCELLED_PIN_INPUT

  const unverifiedApprovals = approvals.filter(({ isUnverified }) => isUnverified)

  const renderApproval = (approval: Approval) => (
    <Touchable
      key={getApprovalKey(approval)}
      onPress={onPressApproval(approval)}
      // One at a time, so that the result always belongs to the selected approval
      disabled={asyncRevoke.loading}
      testID="TokenApprovals/Item"
    >
      <View style={styles.row}>
        <TokenIcon
          token={tokensById[getTokenId(approval.networkId, approval.contract)] ?? {}}
          size={IconSize.LARGE}
        />
        <View style={styles.rowText}>
          <Text style={styles.asset}>{getAssetName(approval)}</Text>
          <Text style={styles.spender}>
            {t('tokenApprovals.spenderOnNetwork', {
              spender: getSpender(approval),
              networkName: NETWORK_NAMES[approval.networkId],
            })}
          </Text>
        </View>
        {asyncRevoke.loading &&
        selected &&
        getApprovalKey(selected) === getApprovalKey(approval) ? (
          <ActivityIndicator color={Colors.loadingIndicator} testID="TokenApprovals/Revoking" />
        ) : (
          <Text style={[styles.amount, isUnlimitedApproval(approval) && styles.unlimited]}>
            {getAmountText(approval)}
          </Text>
        )}
      </View>
    </Touchable>
  )

  const renderRevokeError = () => (
    <InLineNotification
      variant={NotificationVariant.Error}
      title={t('tokenApprovals.revokeError.title')}
      description={t('tokenApprovals.revokeError.description')}
      style={styles.notification}
      testID="TokenApprovals/RevokeError"
    />
  )

  return (
    <>
      <ScrollView
        testID="TokenApprovals"
        contentContainerStyle={[
          styles.container,
          { paddingBottom: Math.max(insets.bottom, Spacing.Thick24) },
        ]}
      >
        <Text style={styles.title}>{t('tokenApprovals.title')}</Text>
        <Text style={styles.description}>{t('tokenApprovals.description')}</Text>

        {asyncApprovals.loading && (
          <ActivityIndicator
            color={Colors.loadingIndicator}
            style={styles.loading}
            testID="TokenApprovals/Loading"
          />
        )}
        {!asyncApprovals.loading && missingNetworkIds.length > 0 && (
          <InLineNotification
            variant={NotificationVariant.Error}
            title={t('tokenApprovals.failed.title')}
            description={t('tokenApprovals.failed.description', {
              networks: getNetworkNames(missingNetworkIds),
            })}
            ctaLabel={t('tokenApprovals.failed.cta')}
            onPressCta={() => void asyncApprovals.execute(walletAddress)}
            style={styles.notification}
            testID="TokenApprovals/Failed"
          />
        )}
        {incompleteNetworkIds.length > 0 && (
          <InLineNotification
            variant={NotificationVariant.Info}
            title={t('tokenApprovals.incomplete.title')}
            description={t('tokenApprovals.incomplete.description', {
              networks: getNetworkNames(incompleteNetworkIds),
            })}
            style={styles.notification}
            testID="TokenApprovals/Incomplete"
          />
        )}
        {asyncApprovals.result && !asyncApprovals.loading && !approvals.length && (
          <Text style={styles.empty}>
            {isIncomplete ? t('tokenApprovals.emptyIncomplete') : t('tokenApprovals.empty')}
          </Text>
        )}

        {hasRevokeError && renderRevokeError()}
        {approvals.filter(({ isUnverified }) => !isUnverified).map(renderApproval)}
        {unverifiedApprovals.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>{t('tokenApprovals.unverified.title')}</Text>
            <Text style={styles.description}>{t('tokenApprovals.unverified.description')}</Text>
            {unverifiedApprovals.map(renderApproval)}
          </>
        )}
      </ScrollView>

      <BottomSheet
        forwardedRef={revokeSheetRef}
        title={t('tokenApprovals.revokeTitle')}
        description={
          selected &&
          t('tokenApprovals.revokeDescription', {
            spender: getSpender(selected),
            asset: getAssetName(selected),
          })
        }
        testId="TokenApprovals/RevokeSheet"
      >
        <View style={styles.sheetContent}>
          {selected && prepared?.type === 'possible' && (
            <EstimatedNetworkFee
              isLoading={asyncPrepare.loading}
              networkId={selected.networkId}
              transactions={getSerializablePreparedTransactions(prepared.transactions)}
            />
          )}
          {selected && prepared?.type === 'not-enough-balance-for-gas' && (
            <InLineNotification
              variant={NotificationVariant.Warning}
              title={t('tokenApprovals.notEnoughGas.title')}
              description={t('tokenApprovals.notEnoughGas.description', {
                feeCurrencies: prepared.feeCurrencies.map(({ symbol }) => symbol).join(', '),
                networkName: NETWORK_NAMES[selected.networkId],
              })}
              style={styles.notification}
              testID="TokenApprovals/NotEnoughGas"
            />
          )}
          {asyncPrepare.error && renderRevokeError()}
          <Button
            text={t('tokenApprovals.revokeAction')}
            onPress={onPressRevoke}
            size={BtnSizes.FULL}
            disabled={prepared?.type !== 'possible' || asyncPrepare.loading}
            showLoading={asyncPrepare.loading}
            testID="TokenApprovals/Revoke"
          />
        </View>
      </BottomSheet>
    </>
  )
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: variables.contentPadding,
  },
  title: {
    ...typeScale.titleMedium,
    marginBottom: Spacing.Smallest8,
  },
  description: {
    ...typeScale.bodyMedium,
    color: Colors.contentSecondary,
    marginBottom: Spacing.Thick24,
  },
  sectionTitle: {
    ...typeScale.titleSmall,
    marginTop: Spacing.Large32,
    marginBottom: Spacing.Smallest8,
  },
  loading: {
    marginVertical: Spacing.Thick24,
  },
  notification: {
    marginBottom: Spacing.Regular16,
  },
  empty: {
    ...typeScale.bodyMedium,
    textAlign: 'center',
    marginVertical: Spacing.Thick24,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.Small12,
    paddingVertical: Spacing.Regular16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderPrimary,
  },
  rowText: {
    flex: 1,
  },
  asset: {
    ...typeScale.labelSemiBoldMedium,
  },
  amount: {
    ...typeScale.labelSemiBoldXSmall,
    paddingHorizontal: Spacing.Smallest8,
    paddingVertical: Spacing.Tiny4,
    borderRadius: Spacing.Smallest8,
    overflow: 'hidden',
    backgroundColor: Colors.backgroundSecondary,
  },
  unlimited: {
    color: Colors.warningPrimary,
    backgroundColor: Colors.warningSecondary,
  },
  spender: {
    ...typeScale.bodySmall,
    color: Colors.contentSecondary,
  },
  sheetContent: {
    marginTop: Spacing.Thick24,
  },
})
