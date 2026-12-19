export const MOBILE_KEYBOARD_INSET_THRESHOLD_PX = 120

/**
 * Calculates the part of the layout viewport obscured by the on-screen keyboard.
 * Small changes caused by browser chrome are ignored to avoid toolbar flicker.
 */
export function getMobileKeyboardInset(
  windowInnerHeight: number,
  visualViewportHeight: number,
  visualViewportOffsetTop = 0,
): number {
  if (![windowInnerHeight, visualViewportHeight, visualViewportOffsetTop].every(Number.isFinite)) {
    return 0
  }

  const inset = Math.max(0, windowInnerHeight - visualViewportHeight - visualViewportOffsetTop)
  return inset > MOBILE_KEYBOARD_INSET_THRESHOLD_PX ? Math.round(inset) : 0
}
