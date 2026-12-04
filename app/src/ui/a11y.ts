import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

export type TextScale = 1 | 1.25 | 1.5
export type A11yPrefs = {
  textScale: TextScale
  highContrast: boolean
  reduceMotion: boolean
  readableFont: boolean
  readingRuler: boolean
}
const KEY = 'calls-a11y'

const osReduce = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const osContrast = () => !!window.matchMedia?.('(prefers-contrast: more)').matches
const defaults = (): A11yPrefs => ({
  textScale: 1,
  highContrast: osContrast(),
  reduceMotion: osReduce(),
  readableFont: false,
  readingRuler: false,
})

const read = (): A11yPrefs => {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...defaults(), ...JSON.parse(raw) }
  } catch {
    /* storage may be blocked */
  }
  return defaults()
}

// One store for the whole page, so every component that calls useA11y() sees the same preferences.
let state: A11yPrefs | null = null
const listeners = new Set<() => void>()
const get = (): A11yPrefs => (state ??= read())
export const applyA11y = (p: A11yPrefs = get()) => {
  const el = document.documentElement
  el.dataset.textScale = String(p.textScale)
  el.dataset.contrast = p.highContrast ? 'high' : 'normal'
  el.dataset.motion = p.reduceMotion ? 'reduce' : 'full'
  el.dataset.font = p.readableFont ? 'readable' : 'brand'
}
const set = (next: A11yPrefs, persist: boolean) => {
  state = next
  applyA11y(next)
  try {
    if (persist) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** Viewer accessibility preferences, written to <html> as data attributes that the stylesheet reacts to. */
export function useA11y() {
  const prefs = useSyncExternalStore(subscribe, get, get)
  useEffect(() => {
    applyA11y(prefs)
  }, [prefs])
  const update = useCallback((patch: Partial<A11yPrefs>) => set({ ...get(), ...patch }, true), [])
  const reset = useCallback(() => set(defaults(), false), [])
  return { prefs, update, reset }
}

const clean = (s: string) => s.replace(/\s*\n+\s*/g, '. ').replace(/\s+/g, ' ').trim()

/** Plain-language text of the call summary, for read-aloud. */
export function summaryText(root: ParentNode = document): string {
  const el = root.querySelector<HTMLElement>('[data-read="summary"]')
  if (!el) return 'There is no call summary on this page.'
  return 'Call summary. ' + clean(el.innerText || el.textContent || '')
}

/** Plain-language text of the main content: section headings, field labels with values, errors. */
export function pageText(root: ParentNode = document): string {
  const out: string[] = []
  root.querySelectorAll<HTMLElement>('[data-read="section"]').forEach((sec) => {
    const h = sec.querySelector<HTMLElement>('.ck__h, h1, h2')
    if (h) out.push(clean(h.innerText))
    sec.querySelectorAll<HTMLElement>('.ds-field').forEach((f) => {
      const label = f.querySelector<HTMLElement>('.ds-field__label')?.innerText ?? ''
      const input = f.querySelector<HTMLInputElement | HTMLSelectElement>('input, select')
      const value = input ? (input instanceof HTMLSelectElement ? input.selectedOptions[0]?.text : input.value) : ''
      out.push(`${clean(label)}: ${value ? value : 'empty'}.`)
    })
    sec.querySelectorAll<HTMLElement>('p, li').forEach((p) => out.push(clean(p.innerText)))
  })
  return out.join(' ')
}

/** Read-aloud through the browser's built-in speech synthesis (no network, no cost). */
export function useSpeech() {
  const supported = 'speechSynthesis' in window
  const [speaking, setSpeaking] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (supported) window.speechSynthesis.cancel()
    }
  }, [supported])
  const stop = useCallback(() => {
    if (supported) window.speechSynthesis.cancel()
    setSpeaking(false)
  }, [supported])
  const speak = useCallback(
    (text: string) => {
      if (!supported || !text) return
      window.speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(text)
      u.lang = document.documentElement.lang || 'en-US'
      u.onend = u.onerror = () => {
        if (alive.current) setSpeaking(false)
      }
      setSpeaking(true)
      window.speechSynthesis.speak(u)
    },
    [supported],
  )
  return useMemo(() => ({ supported, speaking, speak, stop }), [supported, speaking, speak, stop])
}
