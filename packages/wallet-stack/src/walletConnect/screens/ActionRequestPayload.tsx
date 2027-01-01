import { WalletKitTypes } from '@reown/walletkit'
import { SessionTypes } from '@walletconnect/types'
import React, { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import AppAnalytics from 'src/analytics/AppAnalytics'
import { WalletConnectEvents } from 'src/analytics/Events'
import DataFieldWithCopy from 'src/components/DataFieldWithCopy'
import { activeDappSelector } from 'src/dapps/selectors'
import { useSelector } from 'src/redux/hooks'
import { SerializableTransactionRequest } from 'src/viem/preparedTransactionSerialization'
import {
  getDefaultRequestTrackedProperties,
  getDefaultSessionTrackedProperties,
} from 'src/walletConnect/analytics'
import { SupportedActions } from 'src/walletConnect/constants'
import { MessageMethod, SendCallsMethod, TransactionMethod } from 'src/walletConnect/types'
import { hexToString, isHex } from 'viem'

interface BaseProps {
  session: SessionTypes.Struct
  request: WalletKitTypes.EventArguments['session_request']
}

interface MessageProps extends BaseProps {
  method: MessageMethod
}

interface TransactionProps extends BaseProps {
  method: TransactionMethod | SendCallsMethod
  preparedRequest?: SerializableTransactionRequest | SerializableTransactionRequest[]
}

// Invisible characters that can reorder or hide parts of a message, except line breaks and tabs
const HIDDEN_CHARACTERS =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g

function getReadableMessage(param: unknown) {
  // The dapp controls the parameters, so they can have any type
  const message = typeof param === 'string' ? param : JSON.stringify(param ?? '')
  return decodeMessage(message)
    .replace(
      HIDDEN_CHARACTERS,
      (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`
    )
    .replace(/\n{3,}/g, '\n\n')
}

function decodeMessage(message: string) {
  if (!isHex(message)) {
    return message
  }
  const text = hexToString(message)
  // The replacement character means that the bytes are not text, for example a hash
  return text.includes('\uFFFD') ? message : text
}

function ActionRequestPayload(props: MessageProps | TransactionProps) {
  const method = props.method
  const { params } = props.request.params.request

  const { t } = useTranslation()
  const activeDapp = useSelector(activeDappSelector)

  const moreInfoString = useMemo(() => {
    switch (method) {
      case SupportedActions.eth_signTransaction:
      case SupportedActions.eth_sendTransaction:
      case SupportedActions.wallet_sendCalls:
        return JSON.stringify(props.preparedRequest ?? params)
      case SupportedActions.eth_signTypedData:
      case SupportedActions.eth_signTypedData_v4:
        return JSON.stringify(params[1])
      case SupportedActions.personal_sign:
        return getReadableMessage(params[0]) || t('action.emptyMessage')
      // The parameters are in the opposite order of personal_sign
      case SupportedActions.eth_sign:
        return getReadableMessage(params[1]) || t('action.emptyMessage')
      default:
        return null
    }
  }, [method, params, props])

  const handleTrackCopyRequestPayload = () => {
    const defaultTrackedProps = {
      ...getDefaultSessionTrackedProperties(props.session, activeDapp),
      ...getDefaultRequestTrackedProperties(props.request),
    }

    AppAnalytics.track(WalletConnectEvents.wc_copy_request_payload, defaultTrackedProps)
  }

  if (!moreInfoString) {
    return null
  }

  return (
    <DataFieldWithCopy
      label={t('walletConnectRequest.transactionDataLabel')}
      value={moreInfoString}
      copySuccessMessage={t('walletConnectRequest.transactionDataCopied')}
      testID="WalletConnectRequest/ActionRequestPayload"
      onCopy={handleTrackCopyRequestPayload}
      multiline={method === SupportedActions.personal_sign || method === SupportedActions.eth_sign}
    />
  )
}

export default ActionRequestPayload
