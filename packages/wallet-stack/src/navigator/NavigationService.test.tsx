import {
  CommonActions,
  NavigationAction,
  NavigationContainer,
  ParamListBase,
} from '@react-navigation/native'
import { NativeStackScreenProps, createNativeStackNavigator } from '@react-navigation/native-stack'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import React from 'react'
import { Text, View } from 'react-native'
import Button from 'src/components/Button'
import { createBottomSheetNavigator } from '@interaxyz/react-navigation-bottom-sheet'
import {
  navigate,
  navigateBack,
  navigateInitialTab,
  navigationRef,
  navigatorIsReadyRef,
  waitForBottomSheetOpen,
} from 'src/navigator/NavigationService'
import { Screens } from 'src/navigator/Screens'

const Stack = createNativeStackNavigator()

const TestScreen = ({ route }: NativeStackScreenProps<ParamListBase>) => (
  <View>
    <Text>Screen {route.name}</Text>
    <Button onPress={() => navigateBack()} text="Back" />
    <Button onPress={() => navigate(Screens.WithdrawSpend)} text="Go to Withdraw Spend" />
    <Button onPress={() => navigate(Screens.Profile)} text="Go to Profile" />
    <Button onPress={() => navigateInitialTab()} text="Go To Home" />
  </View>
)

const MockedNavigator = () => {
  return (
    <NavigationContainer
      ref={navigationRef}
      onReady={() => {
        navigatorIsReadyRef.current = true
      }}
    >
      <Stack.Navigator initialRouteName={Screens.TabNavigator}>
        <Stack.Screen name={Screens.TabNavigator} component={TestScreen} />
        <Stack.Screen name={Screens.Profile} component={TestScreen} />
        <Stack.Screen name={Screens.WithdrawSpend} component={TestScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  )
}

// Like the app: the root navigator holds the main stack and the bottom sheets above it
const RootStack = createNativeStackNavigator()

const MainStackScreen = () => (
  <Stack.Navigator initialRouteName={Screens.TabNavigator}>
    <Stack.Screen name={Screens.TabNavigator} component={TestScreen} />
    <Stack.Screen name={Screens.WithdrawSpend} component={TestScreen} />
  </Stack.Navigator>
)

const MockedNavigatorWithBottomSheet = () => (
  <NavigationContainer
    navigationInChildEnabled
    ref={navigationRef}
    onReady={() => {
      navigatorIsReadyRef.current = true
    }}
  >
    <RootStack.Navigator>
      <RootStack.Screen name={Screens.MainModal} component={MainStackScreen} />
      <RootStack.Screen name={Screens.FiatExchangeCurrencyBottomSheet} component={TestScreen} />
    </RootStack.Navigator>
  </NavigationContainer>
)

// Like the app: a bottom sheet navigator at the root
const SheetStack = createBottomSheetNavigator()

const MockedBottomSheetNavigator = () => (
  <NavigationContainer
    ref={navigationRef}
    onReady={() => {
      navigatorIsReadyRef.current = true
    }}
  >
    <SheetStack.Navigator>
      <SheetStack.Screen name={Screens.TabNavigator} component={TestScreen} />
      <SheetStack.Screen name={Screens.WalletConnectRequest} component={TestScreen} />
    </SheetStack.Navigator>
  </NavigationContainer>
)

jest.unmock('src/navigator/NavigationService')
jest.unmock('@react-navigation/native')
jest.mock('src/statsig')

describe('NavigationService', () => {
  it('navigate and navigateInitialTab works correctly', async () => {
    const { getByText } = render(<MockedNavigator />)
    fireEvent.press(getByText('Go to Withdraw Spend'))
    await waitFor(() => expect(getByText('Screen WithdrawSpend')).toBeTruthy())
    fireEvent.press(getByText('Go To Home'))
    await waitFor(() => expect(getByText('Screen TabNavigator')).toBeTruthy())
  })

  it('navigateInitialTab closes an open bottom sheet', async () => {
    const { getAllByText, getByText, queryByText } = render(<MockedNavigatorWithBottomSheet />)
    fireEvent.press(getByText('Go to Withdraw Spend'))
    await waitFor(() => expect(getByText('Screen WithdrawSpend')).toBeTruthy())
    act(() => {
      navigationRef.dispatch(CommonActions.navigate(Screens.FiatExchangeCurrencyBottomSheet))
    })
    await waitFor(() => expect(getByText('Screen FiatExchangeCurrencyBottomSheet')).toBeTruthy())

    // Every mounted test screen has this button, and they all call the same function
    fireEvent.press(getAllByText('Go To Home')[0])

    await waitFor(() => expect(getByText('Screen TabNavigator')).toBeTruthy())
    expect(queryByText('Screen FiatExchangeCurrencyBottomSheet')).toBeNull()
    expect(navigationRef.getRootState()!.routes.map((route) => route.name)).toEqual([
      Screens.MainModal,
    ])
  })

  it('navigateBack works correctly', async () => {
    const { getByText } = render(<MockedNavigator />)
    // 2 screens on stack
    fireEvent.press(getByText('Go to Withdraw Spend'))
    await waitFor(() => expect(getByText('Screen WithdrawSpend')).toBeTruthy())
    fireEvent.press(getByText('Back'))
    await waitFor(() => expect(getByText('Screen TabNavigator')).toBeTruthy())

    // 3 screens on stack
    fireEvent.press(getByText('Go to Profile'))
    await waitFor(() => expect(getByText('Screen Profile')).toBeTruthy())
    fireEvent.press(getByText('Go to Withdraw Spend'))
    await waitFor(() => expect(getByText('Screen WithdrawSpend')).toBeTruthy())
    fireEvent.press(getByText('Back'))
    await waitFor(() => expect(getByText('Screen Profile')).toBeTruthy())
  })

  describe('waitForBottomSheetOpen', () => {
    beforeEach(() => {
      jest.useFakeTimers()
    })
    afterEach(() => {
      jest.useRealTimers()
    })

    const openSheet = async () => {
      const result = render(<MockedBottomSheetNavigator />)
      act(() => {
        navigationRef.dispatch(CommonActions.navigate(Screens.WalletConnectRequest))
      })
      await waitFor(() => expect(result.getByText('Screen WalletConnectRequest')).toBeTruthy())
    }

    // What the bottom sheet navigator dispatches when the sheet reports that it is open
    const reportSheetOpen = () => {
      const state = navigationRef.getRootState()!
      act(() => {
        navigationRef.dispatch({
          type: 'SNAP_TO',
          index: 0,
          source: state.routes[1].key,
          target: state.key,
        } as NavigationAction)
      })
    }

    it('returns at once if the sheet is not shown', async () => {
      render(<MockedBottomSheetNavigator />)
      await waitFor(() => expect(navigatorIsReadyRef.current).toBe(true))
      const onDone = jest.fn()
      void waitForBottomSheetOpen(Screens.WalletConnectRequest, 2000).then(onDone)
      await waitFor(() => expect(onDone).toHaveBeenCalled())
    })

    it('waits until the sheet reports that it is open', async () => {
      await openSheet()
      const onDone = jest.fn()
      void waitForBottomSheetOpen(Screens.WalletConnectRequest, 2000).then(onDone)
      await act(async () => {
        await Promise.resolve()
      })
      expect(onDone).not.toHaveBeenCalled()

      reportSheetOpen()
      await waitFor(() => expect(onDone).toHaveBeenCalled())
    })

    it('stops waiting after the timeout', async () => {
      await openSheet()
      const onDone = jest.fn()
      void waitForBottomSheetOpen(Screens.WalletConnectRequest, 2000).then(onDone)
      await act(async () => {
        await Promise.resolve()
      })
      act(() => {
        jest.advanceTimersByTime(1999)
      })
      expect(onDone).not.toHaveBeenCalled()
      act(() => {
        jest.advanceTimersByTime(1)
      })
      await waitFor(() => expect(onDone).toHaveBeenCalled())
    })
  })
})
