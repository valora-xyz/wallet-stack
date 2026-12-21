import { BottomSheetBackdrop, BottomSheetModal, BottomSheetProps } from '@gorhom/bottom-sheet'
import { BottomSheetDefaultBackdropProps } from '@gorhom/bottom-sheet/lib/typescript/components/bottomSheetBackdrop/types'
import React, { useCallback, useImperativeHandle, useRef } from 'react'
import { Keyboard } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'
import styles from 'src/styles/styles'

interface BottomSheetBaseProps {
  forwardedRef: React.RefObject<BottomSheetModal | null>
  children?: React.ReactNode | React.ReactNode[]
  onClose?: () => void
  onOpen?: () => void
  onChange?: BottomSheetProps['onChange']
  snapPoints?: (string | number)[]
  handleComponent?: BottomSheetProps['handleComponent']
  backgroundStyle?: BottomSheetProps['backgroundStyle']
  handleIndicatorStyle?: BottomSheetProps['handleIndicatorStyle']
}

const BottomSheetBase = ({
  forwardedRef,
  children,
  onClose,
  onOpen,
  onChange,
  snapPoints,
  handleComponent,
  backgroundStyle,
  handleIndicatorStyle,
}: BottomSheetBaseProps) => {
  const reduceMotionEnabled = useReducedMotion()

  const renderBackdrop = useCallback(
    (props: BottomSheetDefaultBackdropProps) => (
      <BottomSheetBackdrop
        {...props}
        style={[props.style, styles.bottomSheetBackdrop]}
        disappearsOnIndex={-1}
        appearsOnIndex={0}
      />
    ),
    []
  )

  // fires before bottom sheet animation starts
  const handleAnimate = (fromIndex: number, toIndex: number) => {
    if (toIndex === -1 || fromIndex === -1) {
      // ensure that the keyboard dismiss animation starts at the same time as
      // the bottom sheet
      Keyboard.dismiss()
    }

    if (toIndex === 0) {
      onOpen?.()
    }
  }

  // Present the modal only when it opens for the first time. A modal presented
  // closed (index -1) before it was ever opened blocked all touches on the screen
  // on Android 14 with Reanimated 4. After the first open it stays presented, so
  // close and reopen work as before.
  const modalRef = useRef<BottomSheetModal>(null)
  const isPresentedRef = useRef(false)
  useImperativeHandle(
    forwardedRef,
    () =>
      new Proxy({} as BottomSheetModal, {
        get(_target, prop: keyof BottomSheetModal) {
          const modal = modalRef.current
          if ((prop === 'snapToIndex' || prop === 'expand') && !isPresentedRef.current) {
            return () => {
              isPresentedRef.current = true
              modal?.present()
            }
          }
          const value = modal?.[prop]
          return typeof value === 'function' ? value.bind(modal) : value
        },
      }),
    []
  )

  return (
    <BottomSheetModal
      ref={modalRef}
      index={0}
      snapPoints={snapPoints}
      enableDynamicSizing={!snapPoints}
      enablePanDownToClose
      backdropComponent={renderBackdrop}
      handleComponent={handleComponent}
      handleIndicatorStyle={[styles.bottomSheetHandleIndicator, handleIndicatorStyle]}
      backgroundStyle={[styles.bottomSheetBackground, backgroundStyle]}
      onAnimate={handleAnimate}
      onDismiss={onClose}
      onChange={onChange}
      enableOverDrag={false}
      animateOnMount={!reduceMotionEnabled}
      enableDismissOnClose={false}
      stackBehavior="push"
    >
      {children}
    </BottomSheetModal>
  )
}

export default BottomSheetBase
