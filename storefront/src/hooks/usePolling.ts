"use client"

import { useEffect, useRef } from "react"

/**
 * Runs `callback` on an interval while the tab is visible. Polling pauses when
 * the tab is hidden and resumes immediately when it becomes visible again.
 */
export function usePolling(
  callback: () => Promise<void> | void,
  enabled: boolean,
  intervalMs = 7000
) {
  const callbackRef = useRef(callback)
  callbackRef.current = callback

  useEffect(() => {
    if (!enabled || typeof document === "undefined") return

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let running = false

    const schedule = () => {
      if (cancelled || document.visibilityState !== "visible") return
      if (timer) clearTimeout(timer)
      timer = setTimeout(tick, intervalMs)
    }

    const tick = async () => {
      if (cancelled) return
      if (document.visibilityState !== "visible") {
        timer = null
        return
      }
      if (running) {
        schedule()
        return
      }
      running = true
      try {
        await callbackRef.current()
      } catch {
        // Keep polling after transient failures.
      } finally {
        running = false
        schedule()
      }
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        if (timer) clearTimeout(timer)
        timer = null
        tick()
      } else if (timer) {
        clearTimeout(timer)
        timer = null
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange)
    schedule()

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVisibilityChange)
    }
  }, [enabled, intervalMs])
}
