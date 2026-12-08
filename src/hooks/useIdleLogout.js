import { useEffect } from 'react'

/**
 * Signs the person out after a period of no activity.
 * `minutes` comes from System Settings → Session timeout.
 */
export default function useIdleLogout(onTimeout, minutes = 30) {
  useEffect(() => {
    let timer
    const reset = () => { clearTimeout(timer); timer = setTimeout(onTimeout, minutes * 60 * 1000) }
    const events = ['mousemove', 'keydown', 'click', 'touchstart', 'scroll']
    let throttle = 0
    const onActivity = () => { const now = Date.now(); if (now - throttle > 5000) { throttle = now; reset() } }
    reset()
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }))
    return () => { clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, onActivity)) }
  }, [onTimeout, minutes])
}
