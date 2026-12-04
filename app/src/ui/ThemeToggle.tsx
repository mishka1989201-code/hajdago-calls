import { useTheme } from './theme'
import { MoonIcon, SunIcon } from './icons'

/** Light/dark switch. Default: dark. */
export function ThemeToggle() {
  const { theme, toggle } = useTheme('dark')
  const dark = theme === 'dark'
  return (
    <button type="button" className="ds-theme" role="switch" aria-checked={dark} aria-label="Dark theme" onClick={toggle}>
      <span className="ds-theme__thumb" aria-hidden="true">
        {dark ? <MoonIcon width={15} height={15} /> : <SunIcon width={15} height={15} />}
      </span>
      <SunIcon className="ds-theme__a" width={15} height={15} />
      <MoonIcon className="ds-theme__b" width={15} height={15} />
    </button>
  )
}
