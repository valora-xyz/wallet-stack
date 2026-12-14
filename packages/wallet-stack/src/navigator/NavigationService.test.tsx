import { CommonActions, NavigationContainer, ParamListBase } from '@react-navigation/native'
import { NativeStackScreenProps, createNativeStackNavigator } from '@react-navigation/native-stack'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import React from 'react'
import { Text, View } from 'react-native'
import Button from 'src/components/Button'
import {
  navigate,
  navigateBack,
  navigateInitialTab,
  navigationRef,
  navigatorIsReadyRef,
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
    expect(navigationRef.getRootState().routes.map((route) => route.name)).toEqual([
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
})
