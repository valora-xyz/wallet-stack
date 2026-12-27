import React from 'react'
import { useTranslation } from 'react-i18next'
import { respondToInjectedRequest } from 'src/injectedProvider/injectedRequests'
import { navigateBack } from 'src/navigator/NavigationService'
import { useSelector } from 'src/redux/hooks'
import RequestContent from 'src/walletConnect/screens/RequestContent'
import { currentAccountSelector } from 'src/web3/selectors'

export interface InjectedConnectRequestProps {
  requestId: number
  dappUrl: string
}

export default function InjectedConnectRequest({
  requestId,
  dappUrl,
}: InjectedConnectRequestProps) {
  const { t } = useTranslation()
  const address = useSelector(currentAccountSelector)
  const dappName = new URL(dappUrl).host

  return (
    <RequestContent
      type="confirm"
      buttonText={t('walletConnectRequest.connectWalletAction')}
      onAccept={() => {
        respondToInjectedRequest(requestId, { result: true })
        navigateBack()
      }}
      onDeny={() =>
        respondToInjectedRequest(requestId, { error: { code: 4001, message: 'User rejected' } })
      }
      dappName={dappName}
      dappImageUrl={`${dappUrl}/favicon.ico`}
      title={t('connectToWallet', { dappName })}
      description={t('shareInfo')}
      requestDetails={[{ label: t('address'), value: address }]}
      testId="InjectedConnectRequest"
    />
  )
}
