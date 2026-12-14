import { createClient } from '@segment/analytics-react-native'
import DeviceInfoModule from 'react-native-device-info'
import { PincodeType } from 'src/account/reducer'
import AppAnalyticsModule from 'src/analytics/AppAnalytics'
import { NavigationEvents, OnboardingEvents } from 'src/analytics/Events'
import * as config from 'src/config'
import { store } from 'src/redux/store'
import StatsigClientSingleton from 'src/statsig/client'
import { NetworkId } from 'src/transactions/types'
import { getMockStoreData } from 'test/utils'
import {
  mockCeloAddress,
  mockCeloTokenId,
  mockCeurAddress,
  mockCeurTokenId,
  mockCusdAddress,
  mockCusdTokenId,
  mockPositions,
  mockTestTokenAddress,
  mockTestTokenTokenId,
} from 'test/values'

jest.mock('@segment/analytics-react-native')
jest.mock('@segment/analytics-react-native-plugin-adjust')
jest.mock('@segment/analytics-react-native-plugin-firebase')
jest.mock('@sentry/react-native', () => ({ init: jest.fn() }))
jest.mock('src/redux/store', () => ({ store: { getState: jest.fn() } }))
jest.mock('src/statsig/client')
jest.mock('src/web3/networkConfig', () => {
  const originalModule = jest.requireActual('src/web3/networkConfig')
  return {
    ...originalModule,
    __esModule: true,
    default: {
      ...originalModule.default,
      defaultNetworkId: 'celo-alfajores',
    },
  }
})

const mockMixpanelInit = jest.fn().mockResolvedValue(undefined)
const mockMixpanelTrack = jest.fn()
const mockMixpanelIdentify = jest.fn().mockResolvedValue(undefined)
const mockMixpanelReset = jest.fn()
const mockMixpanelFlush = jest.fn()
const mockMixpanelPeopleSet = jest.fn()
const mockMixpanelOptInTracking = jest.fn()
const mockMixpanelOptOutTracking = jest.fn()
const mockMixpanelConstructor = jest.fn()

jest.mock('mixpanel-react-native', () => ({
  Mixpanel: mockMixpanelConstructor.mockImplementation(() => ({
    init: mockMixpanelInit,
    track: mockMixpanelTrack,
    identify: mockMixpanelIdentify,
    reset: mockMixpanelReset,
    flush: mockMixpanelFlush,
    getPeople: jest.fn(() => ({ set: mockMixpanelPeopleSet })),
    optInTracking: mockMixpanelOptInTracking,
    optOutTracking: mockMixpanelOptOutTracking,
  })),
}))

const mockDeviceId = 'abc-def-123' // mocked in __mocks__/react-native-device-info.ts (but importing from that file causes weird errors)
const expectedSessionId = '453e535d43b22002185f316d5b41561010d9224580bfb608da132e74b128227a'
const mockWalletAddress = '0x12AE66CDc592e10B60f9097a7b0D3C59fce29876' // deliberately using checksummed version here

const mockCreateSegmentClient = jest.mocked(createClient)

const mockStore = jest.mocked(store)
const state = getMockStoreData({
  tokens: {
    tokenBalances: {
      [mockCusdTokenId]: {
        address: mockCusdAddress,
        tokenId: mockCusdTokenId,
        networkId: NetworkId['celo-alfajores'],
        symbol: 'cUSD',
        priceUsd: '1',
        balance: '10',
        priceFetchedAt: Date.now(),
        isFeeCurrency: true,
      },
      [mockCeurTokenId]: {
        address: mockCeurAddress,
        tokenId: mockCeurTokenId,
        networkId: NetworkId['celo-alfajores'],
        symbol: 'cEUR',
        priceUsd: '1.2',
        balance: '20',
        priceFetchedAt: Date.now(),
        isFeeCurrency: true,
      },
      [mockCeloTokenId]: {
        address: mockCeloAddress,
        tokenId: mockCeloTokenId,
        networkId: NetworkId['celo-alfajores'],
        symbol: 'CELO',
        priceUsd: '5',
        balance: '0',
        priceFetchedAt: Date.now(),
        isFeeCurrency: true,
      },
      [mockTestTokenTokenId]: {
        address: mockTestTokenAddress,
        tokenId: mockTestTokenTokenId,
        networkId: NetworkId['celo-alfajores'],
        symbol: 'TT',
        balance: '10',
        priceFetchedAt: Date.now(),
      },
      'celo-alfajores:0xMOO': {
        address: '0xMOO',
        tokenId: 'celo-alfajores:0xMOO',
        networkId: NetworkId['celo-alfajores'],
        symbol: 'MOO',
        priceUsd: '4',
        balance: '0',
        priceFetchedAt: Date.now(),
      },
      'celo-alfajores:0xUBE': {
        address: '0xUBE',
        tokenId: 'celo-alfajores:0xUBE',
        networkId: NetworkId['celo-alfajores'],
        symbol: 'UBE',
        priceUsd: '2',
        balance: '1',
        priceFetchedAt: Date.now(),
      },
    },
  },
  positions: {
    positions: mockPositions,
  },
  web3: {
    account: mockWalletAddress,
  },
  account: {
    pincodeType: PincodeType.CustomPin,
  },
  app: {
    phoneNumberVerified: true,
  },
  points: {
    pointsBalance: '50',
  },
})

// Disable __DEV__ so analytics is enabled
// @ts-ignore
global.__DEV__ = false

const defaultSuperProperties = {
  sAccountAddress: mockWalletAddress, // test for backwards compatibility (this field is NOT lower-cased)
  sAppBuildNumber: '1',
  sAppBundleId: 'org.celo.mobile.debug',
  sAppVersion: '0.0.1',
  sCeloBalance: 0,
  sCeurBalance: 20,
  sCountryCodeAlpha2: 'US',
  sCurrentScreenId: undefined,
  sCusdBalance: 10,
  sDeviceId: mockDeviceId,
  sDeviceLanguage: 'en-US',
  sHasCompletedBackup: false,
  sHasVerifiedNumberCPV: true,
  sHooksPreviewEnabled: false,
  sLanguage: 'es-419',
  sLocalCurrencyCode: 'PHP',
  sNetWorthUsd: 43.910872728527195,
  sOtherTenTokens: 'UBE:1,TT:10',
  sPhoneCountryCallingCode: '+1',
  sPhoneCountryCodeAlpha2: 'US',
  sPincodeType: 'CustomPin',
  sPositionsAppsCount: 1,
  sPositionsCount: 3,
  sPositionsTopTenApps: 'ubeswap:7.91',
  sPrevScreenId: undefined,
  sTokenCount: 4,
  sTopTenPositions: 'ubeswap-G$ / cUSD:4.08,ubeswap-MOO / CELO:2.51,ubeswap-CELO / cUSD:1.32',
  sTotalBalanceUsd: 36,
  sTotalCeloAlfajoresBalanceUsd: 36,
  sTotalPositionsBalanceUsd: 7.910872728527196,
  sWalletAddress: mockWalletAddress.toLowerCase(), // test for backwards compatibility (this field is lower-cased)
  sHasTokenBalance: true,
  sHasCeloAlfajoresTokenBalance: true,
  sPointsBalance: '50',
}

const defaultProperties = {
  ...defaultSuperProperties,
  celoNetwork: 'alfajores',
  sessionId: expectedSessionId,
  timestamp: 1482363367071,
  userAddress: mockWalletAddress.toLowerCase(), // test for backwards compatibility (this field is lower-cased)
  statsigEnvironment: {
    tier: 'development',
  },
}

beforeAll(() => {
  jest.useFakeTimers({ now: 1482363367071 })
})

describe('AppAnalytics', () => {
  let AppAnalytics: typeof AppAnalyticsModule
  let mockConfig: jest.MockedObject<typeof config>
  let mockDeviceInfo: jest.MockedObject<typeof DeviceInfoModule>
  const mockSegmentClient = {
    identify: jest.fn().mockResolvedValue(undefined),
    track: jest.fn().mockResolvedValue(undefined),
    screen: jest.fn().mockResolvedValue(undefined),
    flush: jest.fn().mockResolvedValue(undefined),
    userInfo: {
      get: jest.fn().mockReturnValue({ anonymousId: 'anonId' }),
      set: jest.fn().mockReturnValue(undefined),
    },
    reset: jest.fn(),
    add: jest.fn(),
  }
  mockCreateSegmentClient.mockReturnValue(mockSegmentClient as any)

  beforeEach(() => {
    jest.clearAllMocks()
    jest.unmock('src/analytics/AppAnalytics')
    jest.isolateModules(() => {
      AppAnalytics = require('src/analytics/AppAnalytics').default
      mockConfig = require('src/config')
      mockDeviceInfo = require('react-native-device-info').default
    })

    mockConfig.STATSIG_API_KEY = 'statsig-key'
    mockConfig.STATSIG_ENABLED = true
    mockConfig.SEGMENT_API_KEY = 'segment-key'
    mockConfig.MIXPANEL_TOKEN = 'mixpanel-token'
    mockConfig.MIXPANEL_ENABLED = true
    mockConfig.ENABLED_NETWORK_IDS = ['celo-alfajores']
    mockStore.getState.mockImplementation(() => state)
  })

  describe('init', () => {
    it('initializes segment', async () => {
      await AppAnalytics.init()
      expect(mockCreateSegmentClient).toHaveBeenCalled()
    })

    it('does not initialize segment if SEGMENT_API_KEY is not present', async () => {
      mockConfig.SEGMENT_API_KEY = undefined
      await AppAnalytics.init()
      expect(mockCreateSegmentClient).not.toHaveBeenCalled()
    })

    it('creates statsig client on initialization with Segment anonymous ID when Segment is available', async () => {
      await AppAnalytics.init()
      expect(StatsigClientSingleton.initialize).toHaveBeenCalledWith('anonId')
    })

    it('creates statsig client with device UniqueID when Segment is not available', async () => {
      mockConfig.SEGMENT_API_KEY = undefined
      await AppAnalytics.init()
      expect(StatsigClientSingleton.initialize).toHaveBeenCalledWith('abc-def-123')
    })

    it('does not initialize statsig if STATSIG_ENABLED is false', async () => {
      mockConfig.STATSIG_ENABLED = false
      await AppAnalytics.init()
      expect(StatsigClientSingleton.initialize).not.toHaveBeenCalled()
    })

    it('initializes Mixpanel when MIXPANEL_TOKEN is present', async () => {
      await AppAnalytics.init()
      expect(mockMixpanelConstructor).toHaveBeenCalledWith('mixpanel-token', false, true)
      expect(mockMixpanelInit).toHaveBeenCalledWith(false, undefined, undefined)
    })

    it('does not initialize Mixpanel if MIXPANEL_TOKEN is not present', async () => {
      mockConfig.MIXPANEL_TOKEN = undefined
      mockConfig.MIXPANEL_ENABLED = false
      await AppAnalytics.init()
      expect(mockMixpanelConstructor).not.toHaveBeenCalled()
    })

    it('reads the user agent when analytics is enabled', async () => {
      await AppAnalytics.init()
      expect(mockDeviceInfo.getUserAgent).toHaveBeenCalledTimes(1)
    })

    it('does not read the user agent when analytics is disabled', async () => {
      mockStore.getState.mockImplementation(() => ({
        ...state,
        app: { ...state.app, analyticsEnabled: false },
      }))
      await AppAnalytics.init()
      expect(mockDeviceInfo.getUserAgent).not.toHaveBeenCalled()
    })

    it('initializes Mixpanel with custom API host when provided', async () => {
      mockConfig.MIXPANEL_API_HOST = 'https://api-eu.mixpanel.com'
      await AppAnalytics.init()
      expect(mockMixpanelInit).toHaveBeenCalledWith(false, undefined, 'https://api-eu.mixpanel.com')
    })
  })

  it('delays identify calls until async init has finished', async () => {
    AppAnalytics.identify('0xUSER', { someUserProp: 'testValue' })
    expect(mockSegmentClient.identify).not.toHaveBeenCalled()
    expect(mockMixpanelConstructor).not.toHaveBeenCalled()

    await AppAnalytics.init()
    // Now that init has finished identify should have been called
    expect(mockSegmentClient.identify).toHaveBeenCalledWith('0xUSER', { someUserProp: 'testValue' })
    expect(mockMixpanelIdentify).toHaveBeenCalledWith('0xUSER')
    expect(mockMixpanelPeopleSet).toHaveBeenCalledWith({ someUserProp: 'testValue' })

    // And now test that identify calls go trough directly
    mockSegmentClient.identify.mockClear()
    mockMixpanelIdentify.mockClear()
    mockMixpanelPeopleSet.mockClear()
    AppAnalytics.identify('0xUSER2', { someUserProp: 'testValue2' })
    expect(mockSegmentClient.identify).toHaveBeenCalledWith('0xUSER2', {
      someUserProp: 'testValue2',
    })
    expect(mockMixpanelIdentify).toHaveBeenCalledWith('0xUSER2')
    await mockMixpanelIdentify.mock.results[0].value // await the identify() promise
    expect(mockMixpanelPeopleSet).toHaveBeenCalledWith({ someUserProp: 'testValue2' })
  })

  it('delays track calls until async init has finished', async () => {
    AppAnalytics.track(OnboardingEvents.pin_invalid, { error: 'some error' })
    expect(mockSegmentClient.track).not.toHaveBeenCalled()
    expect(mockMixpanelConstructor).not.toHaveBeenCalled()

    await AppAnalytics.init()
    // Now that init has finished track should have been called
    expect(mockSegmentClient.track).toHaveBeenCalledTimes(1)
    expect(mockSegmentClient.track).toHaveBeenCalledWith(OnboardingEvents.pin_invalid, {
      ...defaultProperties,
      error: 'some error',
    })
    expect(mockMixpanelTrack).toHaveBeenCalledTimes(1)
    expect(mockMixpanelTrack).toHaveBeenCalledWith(OnboardingEvents.pin_invalid, {
      ...defaultProperties,
      error: 'some error',
    })

    // And now test that track calls go trough directly
    mockSegmentClient.track.mockClear()
    mockMixpanelTrack.mockClear()
    AppAnalytics.track(OnboardingEvents.pin_invalid, { error: 'some error' })
    expect(mockSegmentClient.track).toHaveBeenCalledTimes(1)
    expect(mockSegmentClient.track).toHaveBeenCalledWith(OnboardingEvents.pin_invalid, {
      ...defaultProperties,
      error: 'some error',
    })
    expect(mockMixpanelTrack).toHaveBeenCalledTimes(1)
    expect(mockMixpanelTrack).toHaveBeenCalledWith(OnboardingEvents.pin_invalid, {
      ...defaultProperties,
      error: 'some error',
    })
  })

  it('delays screen calls until async init has finished', async () => {
    AppAnalytics.page('Some Page', { someProp: 'testValue' })
    expect(mockSegmentClient.screen).not.toHaveBeenCalled()
    expect(mockMixpanelConstructor).not.toHaveBeenCalled()

    await AppAnalytics.init()
    // Now that init has finished screen should have been called
    expect(mockSegmentClient.screen).toHaveBeenCalledTimes(1)
    expect(mockSegmentClient.screen).toHaveBeenCalledWith('Some Page', {
      ...defaultProperties,
      sCurrentScreenId: 'Some Page',
      someProp: 'testValue',
    })
    expect(mockMixpanelTrack).toHaveBeenCalledTimes(1)
    expect(mockMixpanelTrack).toHaveBeenCalledWith(NavigationEvents.screen_viewed, {
      screen_name: 'Some Page',
      ...defaultProperties,
      sCurrentScreenId: 'Some Page',
      someProp: 'testValue',
    })

    // And now test that page calls go trough directly
    mockSegmentClient.screen.mockClear()
    mockMixpanelTrack.mockClear()
    AppAnalytics.page('Some Page2', { someProp: 'testValue2' })
    expect(mockSegmentClient.screen).toHaveBeenCalledTimes(1)
    expect(mockSegmentClient.screen).toHaveBeenCalledWith('Some Page2', {
      ...defaultProperties,
      sCurrentScreenId: 'Some Page2',
      someProp: 'testValue2',
      sPrevScreenId: 'Some Page',
    })
    expect(mockMixpanelTrack).toHaveBeenCalledTimes(1)
    expect(mockMixpanelTrack).toHaveBeenCalledWith(NavigationEvents.screen_viewed, {
      screen_name: 'Some Page2',
      ...defaultProperties,
      sCurrentScreenId: 'Some Page2',
      someProp: 'testValue2',
      sPrevScreenId: 'Some Page',
    })
  })

  it('adds super properties to all tracked events', async () => {
    await AppAnalytics.init()
    AppAnalytics.track(OnboardingEvents.pin_invalid, { error: 'some error' })
    expect(mockSegmentClient.track).toHaveBeenCalledTimes(1)
    expect(mockSegmentClient.track).toHaveBeenCalledWith(OnboardingEvents.pin_invalid, {
      ...defaultProperties,
      error: 'some error',
    })
    expect(mockMixpanelTrack).toHaveBeenCalledTimes(1)
    expect(mockMixpanelTrack).toHaveBeenCalledWith(OnboardingEvents.pin_invalid, {
      ...defaultProperties,
      error: 'some error',
    })
  })

  it('adds super properties to all screen events', async () => {
    await AppAnalytics.init()
    AppAnalytics.page('ScreenA', { someProp: 'someValue' })
    expect(mockSegmentClient.screen).toHaveBeenCalledTimes(1)
    expect(mockSegmentClient.screen).toHaveBeenCalledWith('ScreenA', {
      ...defaultProperties,
      someProp: 'someValue',
      sCurrentScreenId: 'ScreenA',
    })
    expect(mockMixpanelTrack).toHaveBeenCalledTimes(1)
    expect(mockMixpanelTrack).toHaveBeenCalledWith(NavigationEvents.screen_viewed, {
      screen_name: 'ScreenA',
      ...defaultProperties,
      someProp: 'someValue',
      sCurrentScreenId: 'ScreenA',
    })
  })

  it('resets both Segment and Mixpanel', async () => {
    await AppAnalytics.init()
    await AppAnalytics.reset()
    expect(mockSegmentClient.flush).toHaveBeenCalled()
    expect(mockSegmentClient.reset).toHaveBeenCalled()
    expect(mockMixpanelFlush).toHaveBeenCalled()
    expect(mockMixpanelReset).toHaveBeenCalled()
  })

  it('calls optOutTracking when analytics is disabled', async () => {
    await AppAnalytics.init()
    AppAnalytics.setAnalyticsEnabled(false)
    expect(mockMixpanelOptOutTracking).toHaveBeenCalled()
    expect(mockMixpanelOptInTracking).not.toHaveBeenCalled()
  })

  it('calls optInTracking when analytics is enabled', async () => {
    await AppAnalytics.init()
    AppAnalytics.setAnalyticsEnabled(true)
    expect(mockMixpanelOptInTracking).toHaveBeenCalled()
    expect(mockMixpanelOptOutTracking).not.toHaveBeenCalled()
  })

  it('returns a different sessionId if the time is different', async () => {
    const timestamp = 1482363367070
    Date.now = jest.fn(() => timestamp)
    await AppAnalytics.init()
    AppAnalytics.page('ScreenA')
    expect(mockSegmentClient.screen).toHaveBeenCalledTimes(1)
    expect(mockSegmentClient.screen).toHaveBeenCalledWith('ScreenA', {
      ...defaultProperties,
      sCurrentScreenId: 'ScreenA',
      sessionId: 'bdc761e455b9102eb141594eed7539166564fac4f8a249d19aa232b90e1bc457',
      timestamp,
    })
  })
})
