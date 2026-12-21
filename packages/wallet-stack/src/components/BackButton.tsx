import React, { createContext, useContext } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import BackChevron, { Props as BackChevronProps } from 'src/icons/BackChevron'
import { navigateBack } from 'src/navigator/NavigationService'
import { TopBarIconButton, TopBarIconButtonProps } from 'src/navigator/TopBarButton'
import Colors from 'src/styles/colors'
import { Spacing } from 'src/styles/styles'

type Props = Omit<TopBarIconButtonProps, 'icon'> & BackChevronProps

// True inside the JS-drawn CustomHeader. Outside it, the button sits in a native header,
// where iOS 26+ draws a Liquid Glass capsule around it.
export const InCustomHeaderContext = createContext(false)

const isLiquidGlass = Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) >= 26

function BackButton({
  onPress = navigateBack,
  color = Colors.contentPrimary,
  height = 16,
  style,
  ...props
}: Props) {
  const inCustomHeader = useContext(InCustomHeaderContext)
  return (
    <View style={[styles.container, style]}>
      <TopBarIconButton
        {...props}
        style={isLiquidGlass && !inCustomHeader ? styles.glassButton : styles.button}
        icon={<BackChevron color={color} height={height} />}
        onPress={onPress}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  button: {
    // Quick hack to workaround hitSlop set for the internal Touchable component not working
    // I tried removing the parent view, but it didn't help either
    paddingHorizontal: Spacing.Regular16,
    paddingVertical: Spacing.Small12, // vertical padding slightly smaller so the ripple effect isn't cut off
    left: -Spacing.Regular16,
  },
  // The glass capsule hugs the button, so the offset and wide padding above would push the
  // chevron off center and stretch the capsule into a pill
  glassButton: {
    paddingHorizontal: Spacing.Smallest8,
    paddingVertical: Spacing.Small12,
  },
})

export default BackButton
