import { useEffect, useState } from "react"

/**
 * Returns the current timestamp and re-renders on an interval so auction
 * countdowns tick without a page refresh.
 */
export const useNow = (intervalMs = 1000) => {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    setNow(Date.now())
    const interval = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(interval)
  }, [intervalMs])

  return now
}
