import { useEffect, useRef, useState } from 'react'
import { pageText, summaryText, useA11y, useSpeech, type TextScale } from './a11y'
import { AccessIcon } from './icons'
import { ReadingRuler } from './ReadingRuler'

const SCALES: { v: TextScale; label: string }[] = [
  { v: 1, label: '100%' },
  { v: 1.25, label: '125%' },
  { v: 1.5, label: '150%' },
]

/** Accessibility menu: larger interface, high contrast, less motion, easy-read font, reading ruler, read aloud. */
export function A11yPanel() {
  const [open, setOpen] = useState(false)
  const { prefs, update, reset } = useA11y()
  const speech = useSpeech()
  const btn = useRef<HTMLButtonElement>(null)

  // Escape closes the menu and returns focus to its button.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        btn.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div className="ds-dock">
      {prefs.readingRuler && <ReadingRuler />}
      {open && (
        <div id="ds-a11y-sheet" role="group" aria-label="Accessibility settings" className="ds-cfg__sheet ds-a11y__sheet">
          <p className="ds-cfg__head">Accessibility</p>
          <p className="ds-cfg__sub">Adjust HajdaGo Calls to how you read and see. Your choices are remembered on this device.</p>

          <fieldset className="ds-a11y__group">
            <legend>Interface size</legend>
            <div className="ds-a11y__seg">
              {SCALES.map((s) => (
                <label key={s.v} className="ds-a11y__opt">
                  <input type="radio" name="ds-a11y-scale" checked={prefs.textScale === s.v} onChange={() => update({ textScale: s.v })} />
                  <span>{s.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <label className="ds-a11y__switch">
            <input type="checkbox" role="switch" checked={prefs.highContrast} onChange={(e) => update({ highContrast: e.target.checked })} />
            <span>High contrast</span>
          </label>
          <label className="ds-a11y__switch">
            <input type="checkbox" role="switch" checked={prefs.reduceMotion} onChange={(e) => update({ reduceMotion: e.target.checked })} />
            <span>Reduce motion</span>
          </label>
          <label className="ds-a11y__switch">
            <input type="checkbox" role="switch" checked={prefs.readableFont} onChange={(e) => update({ readableFont: e.target.checked })} />
            <span>Easy-read font</span>
          </label>
          <label className="ds-a11y__switch">
            <input type="checkbox" role="switch" checked={prefs.readingRuler} onChange={(e) => update({ readingRuler: e.target.checked })} />
            <span>Reading ruler</span>
          </label>

          <fieldset className="ds-a11y__group">
            <legend>Read aloud</legend>
            {speech.supported ? (
              <div className="ds-a11y__row">
                <button type="button" className="ds-a11y__btn" onClick={() => speech.speak(summaryText())}>
                  Summary
                </button>
                <button type="button" className="ds-a11y__btn" onClick={() => speech.speak(pageText())}>
                  Page
                </button>
                <button type="button" className="ds-a11y__btn" onClick={speech.stop} disabled={!speech.speaking}>
                  Stop
                </button>
              </div>
            ) : (
              <p className="ds-cfg__sub">Read aloud is not available in this browser.</p>
            )}
            <p className="ds-a11y__note" role="status">
              {speech.speaking ? 'Reading…' : 'Uses your browser voice. Screen readers (VoiceOver, TalkBack, NVDA) also work with this page.'}
            </p>
          </fieldset>

          <button type="button" className="ds-a11y__reset" onClick={reset}>
            Reset to defaults
          </button>
        </div>
      )}
      <button
        ref={btn}
        type="button"
        className="ds-a11y__fab"
        aria-label="Accessibility settings"
        aria-expanded={open}
        aria-controls="ds-a11y-sheet"
        onClick={() => setOpen((o) => !o)}
      >
        <AccessIcon width={32} height={32} />
      </button>
    </div>
  )
}
