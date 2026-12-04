import { useCallback, useEffect, useState } from 'react'

export type Theme = 'light' | 'dark'
export const THEME_KEY = 'calls-theme'

const read = (fallback: Theme): Theme => {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return v === 'light' || v === 'dark' ? v : fallback
  } catch {
    return fallback
  }
}

/** Light/dark switch. Sets data-theme on <html>; the token sheet swaps every semantic value. Remembered on the device. */
export function useTheme(fallback: Theme = 'dark') {
  const [theme, setThemeState] = useState<Theme>(
    () => (document.documentElement.dataset.theme as Theme | undefined) ?? read(fallback),
  )
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  const toggle = useCallback(() => {
    setThemeState((t) => {
      const next: Theme = t === 'light' ? 'dark' : 'light'
      try {
        localStorage.setItem(THEME_KEY, next)
      } catch {
        /* storage may be blocked */
      }
      return next
    })
  }, [])
  return { theme, toggle }
}
