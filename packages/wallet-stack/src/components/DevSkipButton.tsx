import * as React from 'react'
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { connect } from 'react-redux'
import { devModeTriggerClicked } from 'src/account/actions'
import { devModeSelector } from 'src/account/selectors'
import { navigate } from 'src/navigator/NavigationService'
import { StackParamList } from 'src/navigator/types'
import { RootState } from 'src/redux/reducers'
import colors from 'src/styles/colors'
import { typeScale } from 'src/styles/fonts'

interface StateProps {
  devModeActive: boolean
}

interface DispatchProps {
  devModeTriggerClicked: typeof devModeTriggerClicked
}

type OwnProps =
  | {
      nextScreen: keyof StackParamList
      onSkip?: () => void
    }
  | {
      nextScreen?: keyof StackParamList
      onSkip: () => void
    }

type Props = OwnProps & StateProps & DispatchProps

const mapStateToProps = (state: RootState): StateProps => {
  return {
    devModeActive: devModeSelector(state) || false,
  }
}

class DevSkipButton extends React.Component<Props> {
  skip = () => {
    if (this.props.onSkip) {
      this.props.onSkip()
    }
    if (this.props.nextScreen) {
      navigate(this.props.nextScreen)
    }
  }

  devTriggerClicked = () => {
    this.props.devModeTriggerClicked()
  }

  // Always rendered below the nav header (which swallows touches on Android).
  // In dev builds the buttons are coloured and labelled; in release builds they
  // are transparent so the trigger stays hidden.
  render() {
    const { devModeActive, nextScreen } = this.props
    const colorless = !__DEV__ && styles.colorless
    const textColorless = !__DEV__ && styles.textColorless
    return (
      <View style={styles.container}>
        {devModeActive ? (
          <TouchableOpacity
            style={[styles.button, styles.skipButton, colorless]}
            onPress={this.skip}
            testID={nextScreen ? `ButtonSkipTo${nextScreen}` : 'ButtonSkip'}
          >
            <Text style={[styles.text, textColorless]}>{'Skip\n(dev only)'}</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[styles.button, styles.triggerButton, colorless]}
            onPress={this.devTriggerClicked}
            testID="DevModeTrigger"
          >
            <Text style={[styles.text, textColorless]}>{'Debug\n(dev only)'}</Text>
          </TouchableOpacity>
        )}
      </View>
    )
  }
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 120,
    right: 10,
    zIndex: 100,
  },
  button: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    alignItems: 'center',
  },
  skipButton: {
    backgroundColor: colors.errorPrimary,
  },
  triggerButton: {
    backgroundColor: colors.warningPrimary,
  },
  colorless: {
    backgroundColor: 'transparent',
  },
  text: {
    ...typeScale.labelXXSmall,
    color: 'white',
    textAlign: 'center',
  },
  textColorless: {
    color: 'transparent',
  },
})

export default connect<StateProps, DispatchProps, {}, RootState>(mapStateToProps, {
  devModeTriggerClicked,
})(DevSkipButton)
