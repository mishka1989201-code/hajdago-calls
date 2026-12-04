import { useEffect, useState } from 'react'

/** Reading ruler: dims the page except a band that follows the pointer and keyboard focus. */
export function ReadingRuler() {
  const [y, setY] = useState<number | null>(null)
  useEffect(() => {
    const move = (e: PointerEvent) => setY(e.clientY)
    const focus = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null
      if (t?.getBoundingClientRect) {
        const r = t.getBoundingClientRect()
        setY(r.top + r.height / 2)
      }
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('focusin', focus)
    return () => {
      document.removeEventListener('pointermove', move)
      document.removeEventListener('focusin', focus)
    }
  }, [])
  const top = (y ?? 240) - 40
  return (
    <div className="ds-ruler" aria-hidden="true">
      <div className="ds-ruler__dim" style={{ top: 0, height: Math.max(0, top) }} />
      <div className="ds-ruler__dim" style={{ top: top + 80, bottom: 0 }} />
    </div>
  )
}
