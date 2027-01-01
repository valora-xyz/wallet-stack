import { WalletKitTypes } from '@reown/walletkit'
import { SessionTypes } from '@walletconnect/types'

const TOPIC_PREFIX = 'injected:'

type Request = WalletKitTypes.EventArguments['session_request']

export interface RpcError {
  code: number
  message: string
  data?: unknown
}

export type InjectedResponse = { result: unknown } | { error: RpcError }

// Requests that wait for the user. They can't be in redux because functions are not serializable.
const responders = new Map<number, (response: InjectedResponse) => void>()

let lastId = 0

export function waitForResponse(start: (id: number) => void): Promise<InjectedResponse> {
  // WalletConnect ids are positive, so negative ids never clash with them in the request queue
  const id = --lastId
  return new Promise((resolve) => {
    responders.set(id, resolve)
    start(id)
  })
}

export function respondToInjectedRequest(id: number, response: InjectedResponse) {
  responders.get(id)?.(response)
  responders.delete(id)
}

export function isInjectedTopic(topic: string) {
  return topic.startsWith(TOPIC_PREFIX)
}

/**
 * Requests of the in-app browser use the same queue and screens as WalletConnect requests, so give
 * them the same shape. The topic has the origin of the page instead of a WalletConnect session.
 */
export function createInjectedRequest({
  id,
  origin,
  chainId,
  method,
  params,
}: {
  id: number
  origin: string
  chainId: string
  method: string
  params: unknown[]
}): Request {
  return {
    id,
    topic: `${TOPIC_PREFIX}${origin}`,
    params: { chainId, request: { method, params } },
    verifyContext: { verified: { origin, validation: 'VALID', verifyUrl: '' } },
  }
}

export function getInjectedSession(topic: string): SessionTypes.Struct | undefined {
  if (!isInjectedTopic(topic)) {
    return undefined
  }
  const url = topic.slice(TOPIC_PREFIX.length)
  return {
    topic,
    relay: { protocol: 'injected' },
    requiredNamespaces: {},
    namespaces: {},
    // Show the host name. The page controls its title, so it could use the name of another dapp.
    peer: { metadata: { name: new URL(url).host, description: '', url, icons: [] } },
  } as unknown as SessionTypes.Struct
}
