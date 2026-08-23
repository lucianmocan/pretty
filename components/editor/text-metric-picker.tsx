'use client'

import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { compactNumber } from '@/lib/tiptap/text-typography'

export function TextMetricPicker({
  value,
  options,
  min,
  max,
  step,
  unit,
  ariaLabel,
  onChange,
  mixed = false,
}: {
  value: number
  options: number[]
  min: number
  max: number
  step: number
  unit: string
  ariaLabel: string
  onChange: (value: number) => void
  mixed?: boolean
}) {
  const [open, setOpen] = useState(false)
  const externalDraft = mixed ? '' : compactNumber(value)
  const [draft, setDraft] = useState(() => externalDraft)
  const [lastExternalDraft, setLastExternalDraft] = useState(() => externalDraft)
  if (externalDraft !== lastExternalDraft) {
    setLastExternalDraft(externalDraft)
    setDraft(externalDraft)
  }

  const applyDraft = (next: string) => {
    setDraft(next)
    const parsed = Number(next)
    if (next.trim() !== '' && Number.isFinite(parsed) && parsed >= min && parsed <= max) {
      onChange(parsed)
    }
  }

  const commitDraft = () => {
    const parsed = Number(draft)
    if (draft.trim() === '' || !Number.isFinite(parsed)) {
      setDraft(mixed ? '' : compactNumber(value))
      return
    }
    const next = Math.min(max, Math.max(min, parsed))
    setDraft(compactNumber(next))
    if (next !== value) onChange(next)
  }

  return (
    <div className="scripture-text-metric-picker">
      <input
        className="scripture-text-metric-input"
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={draft}
        placeholder={mixed ? 'Mixed' : undefined}
        aria-label={ariaLabel}
        onChange={(event) => applyDraft(event.target.value)}
        onBlur={commitDraft}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') {
            setDraft(mixed ? '' : compactNumber(value))
            event.currentTarget.blur()
          }
        }}
      />
      <Popover open={open} onOpenChange={(next) => {
        setOpen(next)
        if (next) setDraft(mixed ? '' : compactNumber(value))
      }}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="scripture-text-metric-chevron"
            aria-label={`${ariaLabel} presets`}
          >
            <ChevronDown />
          </button>
        </PopoverTrigger>
        <PopoverContent className="scripture-text-metric-popover" align="end" sideOffset={4}>
          <div className="scripture-text-metric-options">
            {options.map((option) => (
              <button
                type="button"
                key={option}
                className="scripture-text-metric-option"
                data-selected={!mixed && Math.abs(option - value) < 0.001 || undefined}
                onClick={() => {
                  onChange(option)
                  setDraft(compactNumber(option))
                  setOpen(false)
                }}
              >
                {compactNumber(option)}{unit}
              </button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
