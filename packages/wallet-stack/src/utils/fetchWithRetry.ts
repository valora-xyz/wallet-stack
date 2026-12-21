import Logger from 'src/utils/Logger'
import { fetchWithTimeout } from 'src/utils/fetchWithTimeout'
import { call, delay } from 'typed-redux-saga'

const TAG = 'utils/fetchWithRetry'

const MAX_ATTEMPTS = 3
const RETRY_BASE_DELAY_MS = 1000
const RETRY_MAX_DELAY_MS = 2000

function getRetryDelayMs(response: Response | undefined, attempt: number) {
  const retryAfter = response?.headers.get('Retry-After')
  const retryAfterMs = retryAfter
    ? Number.isNaN(Number(retryAfter))
      ? Date.parse(retryAfter) - Date.now()
      : Number(retryAfter) * 1000
    : NaN
  const delayMs = Number.isNaN(retryAfterMs)
    ? RETRY_BASE_DELAY_MS * 2 ** (attempt - 1)
    : retryAfterMs
  // Keep the wait short, the onboarding flow waits for these requests
  return Math.min(Math.max(delayMs, 0), RETRY_MAX_DELAY_MS)
}

// Retries rate limits (429), server errors (5xx) and network errors, for example a short loss of
// the connection when the phone changes networks. Returns the last response, or throws the last
// network error.
export function* fetchWithRetry(url: string, init?: RequestInit) {
  for (let attempt = 1; ; attempt++) {
    let response: Response | undefined
    try {
      response = yield* call(fetchWithTimeout, url, init)
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS) {
        throw error
      }
    }
    if (
      response &&
      (attempt >= MAX_ATTEMPTS || (response.status !== 429 && response.status < 500))
    ) {
      return response
    }
    Logger.warn(
      TAG,
      `Attempt ${attempt} failed with ${response?.status ?? 'a network error'}, retrying`
    )
    yield* delay(getRetryDelayMs(response, attempt))
  }
}
