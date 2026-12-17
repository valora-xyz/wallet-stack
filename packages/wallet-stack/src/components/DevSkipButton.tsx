import * as React from 'react'
import { StyleSheet, Text, TouchableOpacity, TouchableWithoutFeedback, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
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

  render() {
    if (__DEV__) {
      return this.renderDev()
    }
    return (
      <SafeAreaView style={styles.devButtonContainer}>
        {this.props.devModeActive && (
          <View style={styles.devButtonContent}>
            <TouchableOpacity
              style={[styles.devButton, styles.skipButton]}
              onPress={this.skip}
              testID={this.props.nextScreen ? `ButtonSkipTo${this.props.nextScreen}` : 'ButtonSkip'}
            />
          </View>
        )}
        {!this.props.devModeActive && (
          <TouchableWithoutFeedback style={styles.hiddenButton} onPress={this.devTriggerClicked}>
            <Text>{'   '}</Text>
          </TouchableWithoutFeedback>
        )}
      </SafeAreaView>
    )
  }

  // In dev builds, show labelled solid buttons below the nav header (which
  // swallows touches on Android) instead of the invisible release trigger.
  renderDev() {
    const { devModeActive, nextScreen } = this.props
    return (
      <View style={styles.devOnlyContainer}>
        {devModeActive ? (
          <TouchableOpacity
            style={[styles.devOnlyButton, styles.skipButton]}
            onPress={this.skip}
            testID={nextScreen ? `ButtonSkipTo${nextScreen}` : 'ButtonSkip'}
          >
            <Text style={styles.devOnlyText}>{'Skip\n(dev only)'}</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[styles.devOnlyButton, styles.devOnlyTrigger]}
            onPress={this.devTriggerClicked}
            testID="DevModeTrigger"
          >
            <Text style={styles.devOnlyText}>{'Debug\n(dev only)'}</Text>
          </TouchableOpacity>
        )}
      </View>
    )
  }
}

const styles = StyleSheet.create({
  devButtonContainer: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 60,
    height: 35,
    zIndex: 100,
  },
  devButtonContent: {
    flex: 1,
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  devButton: {
    width: 25,
    height: 25,
  },
  skipButton: {
    backgroundColor: colors.errorPrimary,
  },
  hiddenButton: {
    flex: 1,
  },
  devOnlyContainer: {
    position: 'absolute',
    top: 120,
    right: 10,
    zIndex: 100,
  },
  devOnlyButton: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    alignItems: 'center',
  },
  devOnlyTrigger: {
    backgroundColor: colors.warningPrimary,
  },
  devOnlyText: {
    ...typeScale.labelXXSmall,
    color: 'white',
    textAlign: 'center',
  },
})

export default connect<StateProps, DispatchProps, {}, RootState>(mapStateToProps, {
  devModeTriggerClicked,
})(DevSkipButton)
