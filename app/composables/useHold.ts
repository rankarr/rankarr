// Tap or hold: a heart, or a button in Swipe. Held for half a second it catches fire, and letting go is "Can't wait"; moving off it first is neither.
// A phone sends no click after a long press, and a mouse does, so the hold is counted when it is let go.
export const HOLD = 500
export function useHold<T>(tap: (x: T) => void, held: (x: T) => void, may: (x: T) => boolean = () => true) {
  const hot = shallowRef<T | null>(null); let timer: ReturnType<typeof setTimeout> | undefined; let spent = false
  const stop = () => { clearTimeout(timer); hot.value = null }
  onUnmounted(stop)
  const on = (x: T) => ({
    pointerdown: (e: PointerEvent) => { stop(); spent = false; if (e.button === 0 && may(x)) timer = setTimeout(() => { hot.value = x }, HOLD) },
    pointerup: () => { const was = hot.value !== null; stop(); if (was) { spent = true; held(x) } },
    pointerleave: stop, pointercancel: stop,
    contextmenu: (e: Event) => { if (may(x)) e.preventDefault() },
    click: () => { if (spent) spent = false; else tap(x) },
  })
  return { hot, on }
}
