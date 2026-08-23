import { useState, type ReactNode } from 'react'
import { Input } from '@/components/ui/input'

interface IconFieldProps {
  icon: ReactNode
  value: number
  onChange: (value: number) => void
  min?: number
  title?: string
}

/** A numeric input with a small leading icon instead of a text label --
 * Figma-style compact property field (gap/padding/radius/width/height).
 *
 * Keeps its own draft string rather than rendering `value` straight into the
 * input on every keystroke: clearing the field to type a replacement value
 * briefly makes it empty, which as a fully-controlled `Number(e.target.value)`
 * (`Number('') === 0`) would immediately commit and clamp to `min` -- the
 * committed value then re-renders the input as `min` before the next digit
 * lands, so a custom value could never actually be typed, only reached via
 * the native step arrows afterward. Below-min or invalid drafts are held
 * locally and only clamped/committed on blur, mirroring the same pattern
 * `TextMetricPicker` already uses for exactly this class of numeric field. */
export function IconField({ icon, value, onChange, min = 0, title }: IconFieldProps) {
  const [draft, setDraft] = useState(() => String(value))
  const [lastExternalValue, setLastExternalValue] = useState(value)
  if (value !== lastExternalValue) {
    setLastExternalValue(value)
    setDraft(String(value))
  }

  const commitDraft = () => {
    const parsed = Number(draft)
    if (draft.trim() === '' || !Number.isFinite(parsed)) {
      setDraft(String(value))
      return
    }
    const next = Math.max(min, parsed)
    setDraft(String(next))
    if (next !== value) onChange(next)
  }

  return (
    <span className="field-with-icon" title={title}>
      {icon}
      <Input
        type="number"
        min={min}
        value={draft}
        onChange={(e) => {
          const next = e.target.value
          setDraft(next)
          const parsed = Number(next)
          if (next.trim() !== '' && Number.isFinite(parsed) && parsed >= min) onChange(parsed)
        }}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            setDraft(String(value))
            e.currentTarget.blur()
          }
        }}
      />
    </span>
  )
}
