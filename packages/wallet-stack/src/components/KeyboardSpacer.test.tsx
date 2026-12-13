import KeyboardSpacer from 'src/components/KeyboardSpacer'

describe('KeyboardSpacer.relativeKeyboardHeight', () => {
  const spacer = new KeyboardSpacer({})
  const keyboard = { screenX: 0, screenY: 500, width: 400, height: 300 }

  it('returns the overlap of the view and the keyboard', () => {
    expect(spacer.relativeKeyboardHeight({ x: 0, y: 600, width: 400, height: 0 }, keyboard)).toBe(
      100
    )
  })

  it('returns 0 for a view above the keyboard', () => {
    expect(spacer.relativeKeyboardHeight({ x: 0, y: 400, width: 400, height: 50 }, keyboard)).toBe(
      0
    )
  })

  it('returns no more than the keyboard height for a view below the screen', () => {
    // e.g. the content of a closed bottom sheet, which waits below the screen
    expect(spacer.relativeKeyboardHeight({ x: 0, y: 2300, width: 400, height: 0 }, keyboard)).toBe(
      300
    )
    expect(
      spacer.relativeKeyboardHeight(
        { x: 0, y: 2300, width: 400, height: 0 },
        { ...keyboard, screenY: 800, height: 0 }
      )
    ).toBe(0)
  })
})
