'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDownIcon, LoaderCircle, Monitor, Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { selectTriggerStyles } from '@/components/ui/select'
import { GoogleFontLoader } from './google-font-loader'
import { NotificationChip } from '@/components/ui/notification-chip'
import { cn } from '@/lib/utils'
import {
  LOCAL_TEXT_FONT,
  loadGoogleFontCatalog,
  textFontFamilyCss,
  type GoogleFontFamily,
  type TextFontSelection,
} from '@/lib/google-fonts'
import {
  getCachedSystemFontCatalog,
  loadSystemFontCatalog,
  systemFontAccessSupported,
  systemFontPermissionGranted,
  type SystemFontFamily,
} from '@/lib/system-fonts'

const RECENT_FONTS_KEY = 'scripture:recent-text-fonts'
const MAX_RESULTS = 120

function readRecents(): TextFontSelection[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_FONTS_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed
      .map((value): TextFontSelection | null => {
        // Migrate the original string-only Google font history in place.
        if (typeof value === 'string') return { family: value, source: 'google' }
        if (!value || typeof value !== 'object') return null
        const candidate = value as Partial<TextFontSelection>
        if (typeof candidate.family !== 'string') return null
        if (candidate.source !== 'google' && candidate.source !== 'system') return null
        return { family: candidate.family, source: candidate.source }
      })
      .filter((value): value is TextFontSelection => value !== null)
      .slice(0, 8)
  } catch {
    return []
  }
}

function rememberFont(selection: TextFontSelection): TextFontSelection[] {
  const next = [
    selection,
    ...readRecents().filter((item) => item.family !== selection.family || item.source !== selection.source),
  ].slice(0, 8)
  localStorage.setItem(RECENT_FONTS_KEY, JSON.stringify(next))
  return next
}

function systemFontAccessError(reason: unknown): string {
  if (reason instanceof DOMException && reason.name === 'NotAllowedError') {
    return 'Device font access is blocked. Allow local fonts for this site in your browser settings, then try again.'
  }
  if (reason instanceof DOMException && reason.name === 'SecurityError') {
    return 'Device fonts are blocked by browser or site settings. Allow local fonts for this site, then try again.'
  }
  if (reason instanceof DOMException && reason.name === 'AbortError') {
    return 'The device font request was dismissed. Try again when you are ready.'
  }
  return 'Could not read fonts from this device. Check this site’s local-font permission in your browser settings, then try again.'
}

export function FontPicker({
  value,
  onChange,
  mixed = false,
}: {
  value: TextFontSelection
  onChange: (font: TextFontSelection) => void
  mixed?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const [catalog, setCatalog] = useState<GoogleFontFamily[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [previewFont, setPreviewFont] = useState<TextFontSelection>(value)
  const [recents, setRecents] = useState<TextFontSelection[]>([])
  const [systemCatalog, setSystemCatalog] = useState<SystemFontFamily[]>(() => getCachedSystemFontCatalog())
  const [systemLoading, setSystemLoading] = useState(false)
  const [systemError, setSystemError] = useState<string | null>(null)
  const [systemSuccess, setSystemSuccess] = useState<string | null>(null)
  const usingSystemFonts = systemCatalog.length > 0

  useEffect(() => {
    if (!systemSuccess) return
    const timeout = window.setTimeout(() => setSystemSuccess(null), 3000)
    return () => window.clearTimeout(timeout)
  }, [systemSuccess])

  useEffect(() => {
    let cancelled = false
    void systemFontPermissionGranted().then(async (granted) => {
      if (!granted || cancelled) return
      try {
        const fonts = await loadSystemFontCatalog()
        if (!cancelled) setSystemCatalog(fonts)
      } catch {
        // Permission or browser settings may have changed since the query.
      }
    })

    return () => {
      cancelled = true
    }
  }, [])

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) return
    setRecents(readRecents())
    setPreviewFont(value)
    const cachedSystemFonts = getCachedSystemFontCatalog()
    if (cachedSystemFonts.length > 0) setSystemCatalog(cachedSystemFonts)
    if (catalog.length > 0) return
    setLoading(true)
    setError(null)
    void loadGoogleFontCatalog()
      .then(setCatalog)
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Could not load fonts'))
      .finally(() => setLoading(false))
  }

  const normalizedQuery = query.trim().toLocaleLowerCase()
  const [highlightState, setHighlightState] = useState({ query: normalizedQuery, open, index: 0 })
  if (highlightState.query !== normalizedQuery || highlightState.open !== open) {
    setHighlightState({ query: normalizedQuery, open, index: 0 })
  }
  const highlightedIndex = highlightState.index
  const filteredGoogleFonts = useMemo(() => {
    const matches = normalizedQuery
      ? catalog.filter((font) => font.family.toLocaleLowerCase().includes(normalizedQuery))
      : catalog
    return matches.slice(0, MAX_RESULTS)
  }, [catalog, normalizedQuery])
  const filteredSystemFonts = useMemo(() => {
    const matches = normalizedQuery
      ? systemCatalog.filter((font) => font.family.toLocaleLowerCase().includes(normalizedQuery))
      : systemCatalog
    return matches.slice(0, MAX_RESULTS)
  }, [normalizedQuery, systemCatalog])

  const requestSystemFonts = async () => {
    if (!systemFontAccessSupported()) {
      setSystemSuccess(null)
      setSystemError(
        'This browser cannot list device fonts. Try desktop Chrome or Edge, and check that local font access is enabled.'
      )
      return
    }
    setSystemLoading(true)
    setSystemError(null)
    setSystemSuccess(null)
    try {
      const fonts = await loadSystemFontCatalog()
      setSystemCatalog(fonts)
      if (fonts.length === 0) {
        setSystemError('No device fonts were shared with this site.')
      } else {
        setSystemSuccess('Device fonts are now available.')
      }
    } catch (reason) {
      setSystemError(systemFontAccessError(reason))
    } finally {
      setSystemLoading(false)
    }
  }

  const select = (selection: TextFontSelection) => {
    if (selection.source !== 'local') setRecents(rememberFont(selection))
    onChange(selection)
    setPreviewFont(selection)
    setOpen(false)
    setQuery('')
  }

  const notificationHost =
    typeof document === 'undefined' ? null : document.getElementById('scripture-notification-host')
  // Memoized: this feeds navigableFonts below, which an effect depends on --
  // a fresh array reference every render (from a plain .filter()) would
  // retrigger that effect every render regardless of whether recents/mixed/
  // value actually changed, looping forever.
  const visibleRecents = useMemo(
    () => recents.filter((font) => mixed || font.family !== value.family || font.source !== value.source),
    // Depend on the primitive fields, not the `value` object itself -- callers
    // (e.g. the bubble toolbar) pass a fresh `{ family, source }` literal on
    // every render, which would otherwise recompute (and, transitively via
    // navigableFonts below, retrigger an effect) on every render regardless
    // of whether the font actually changed.
    [recents, mixed, value.family, value.source]
  )

  // Flat, arrow-key-navigable view of every selectable row, in the same
  // order they're rendered below -- the "use fonts from this device" action
  // isn't a font selection, so it's excluded and reachable by Tab only.
  const navigableFonts = useMemo<Array<{ family: string; source: TextFontSelection['source']; detail?: string; section: string }>>(() => {
    const entries: Array<{ family: string; source: TextFontSelection['source']; detail?: string; section: string }> = []
    if (!normalizedQuery) {
      for (const font of visibleRecents) entries.push({ family: font.family, source: font.source, section: 'recent' })
      if (mixed || value.family !== LOCAL_TEXT_FONT.family || value.source !== LOCAL_TEXT_FONT.source) {
        entries.push({ family: LOCAL_TEXT_FONT.family, source: LOCAL_TEXT_FONT.source, detail: 'Built in', section: 'built-in' })
      }
    }
    for (const font of filteredSystemFonts) {
      entries.push({
        family: font.family,
        source: 'system',
        detail: font.styles.length > 0 ? `${font.styles.length} ${font.styles.length === 1 ? 'style' : 'styles'}` : 'On device',
        section: 'system',
      })
    }
    if (!loading && !error) {
      for (const font of filteredGoogleFonts) {
        entries.push({ family: font.family, source: 'google', detail: font.variable ? 'Variable' : undefined, section: 'google' })
      }
    }
    return entries
  }, [normalizedQuery, visibleRecents, mixed, value.family, value.source, filteredSystemFonts, loading, error, filteredGoogleFonts])

  const navIndexByKey = useMemo(() => {
    const map = new Map<string, number>()
    navigableFonts.forEach((entry, index) => {
      map.set(`${entry.section}:${entry.source}:${entry.family}`, index)
    })
    return map
  }, [navigableFonts])

  useEffect(() => {
    if (navigableFonts.length === 0) return
    listRef.current
      ?.querySelector(`[data-nav-index="${highlightedIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [highlightedIndex, navigableFonts])

  const highlightedFont = navigableFonts[Math.min(highlightedIndex, navigableFonts.length - 1)]
  const displayedPreviewFont = open && highlightedFont
    ? { family: highlightedFont.family, source: highlightedFont.source }
    : previewFont

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (navigableFonts.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setHighlightState((current) => ({ ...current, index: Math.min(current.index + 1, navigableFonts.length - 1) }))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlightState((current) => ({ ...current, index: Math.max(current.index - 1, 0) }))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const font = navigableFonts[highlightedIndex]
      if (font) select(font)
    }
  }

  const row = (
    family: string,
    source: TextFontSelection['source'],
    detail?: string,
    section = 'catalog',
    navIndex?: number
  ) => {
    const selected = !mixed && value.family === family && value.source === source
    return (
      <button
        key={`${section}:${source}:${family}`}
        type="button"
        role="option"
        aria-selected={navIndex === highlightedIndex}
        className="scripture-font-picker-row"
        data-selected={selected || undefined}
        data-highlighted={navIndex === highlightedIndex || undefined}
        data-nav-index={navIndex}
        data-font-source={source}
        data-font-family={family}
        onPointerEnter={() => {
          setPreviewFont({ family, source })
          if (navIndex !== undefined) setHighlightState((current) => ({ ...current, index: navIndex }))
        }}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => select({ family, source })}
      >
        <span>{family}</span>
        {detail && <small>{detail}</small>}
        {selected && <Check className="scripture-font-picker-row-icon" aria-hidden="true" />}
      </button>
    )
  }

  return (
    <>
      {systemError && notificationHost && createPortal(
        <NotificationChip
          variant="error"
          action={<button type="button" onClick={() => setSystemError(null)}>Dismiss</button>}
        >
          {systemError}
        </NotificationChip>,
        notificationHost
      )}
      {systemSuccess && notificationHost && createPortal(
        <NotificationChip variant="success">
          {systemSuccess}
        </NotificationChip>,
        notificationHost
      )}
      <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-slot="select-trigger"
          data-size="sm"
          className={cn(selectTriggerStyles, 'scripture-font-picker-trigger')}
          onMouseDown={(event) => event.preventDefault()}
          aria-label={mixed ? 'Font: Mixed' : `Font: ${value.family}`}
        >
          <span>{mixed ? 'Mixed' : value.family}</span>
          <ChevronDownIcon className="pointer-events-none size-4 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="scripture-font-picker" align="start" sideOffset={8}>
        <GoogleFontLoader families={displayedPreviewFont.source === 'google' ? [displayedPreviewFont.family] : []} />
        <div className="scripture-font-picker-search">
          <Search aria-hidden="true" />
          <Input
            autoFocus
            className="h-7 text-xs"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search fonts…"
            aria-label="Search fonts"
            role="combobox"
            aria-expanded={open}
            aria-controls="scripture-font-picker-listbox"
          />
        </div>
        <div
          className="scripture-font-picker-preview"
          style={{
            fontFamily: textFontFamilyCss(displayedPreviewFont.family, displayedPreviewFont.source),
          }}
        >
          The quick brown fox jumps over the lazy dog.
        </div>
        <div className="scripture-font-picker-list" ref={listRef} id="scripture-font-picker-listbox" role="listbox">
          {!normalizedQuery && !usingSystemFonts && (
            <button
              type="button"
              className="scripture-font-picker-row scripture-font-picker-device-button"
              aria-disabled={systemLoading || usingSystemFonts}
              tabIndex={systemLoading || usingSystemFonts ? -1 : undefined}
              onClick={() => {
                if (!systemLoading && !usingSystemFonts) void requestSystemFonts()
              }}
            >
              <span>
                {systemLoading
                  ? 'Reading device fonts…'
                  : usingSystemFonts
                    ? 'Using fonts from this device'
                    : 'Use fonts from this device'}
              </span>
              {systemLoading
                ? <LoaderCircle className="scripture-font-picker-row-icon animate-spin" />
                : usingSystemFonts
                  ? <Check className="scripture-font-picker-row-icon" aria-hidden="true" />
                  : <Monitor className="scripture-font-picker-row-icon" aria-hidden="true" />}
            </button>
          )}
          {!normalizedQuery && visibleRecents.length > 0 && (
            <div className="scripture-font-picker-label">Recent</div>
          )}
          {!normalizedQuery && visibleRecents.map((font) =>
            row(font.family, font.source, undefined, 'recent', navIndexByKey.get(`recent:${font.source}:${font.family}`))
          )}
          {!normalizedQuery && (mixed || value.family !== LOCAL_TEXT_FONT.family || value.source !== LOCAL_TEXT_FONT.source) &&
            row(
              LOCAL_TEXT_FONT.family,
              LOCAL_TEXT_FONT.source,
              'Built in',
              'built-in',
              navIndexByKey.get(`built-in:${LOCAL_TEXT_FONT.source}:${LOCAL_TEXT_FONT.family}`)
            )}
          {filteredSystemFonts.length > 0 && (
            <div className="scripture-font-picker-label scripture-font-picker-device-label">
              <span>On this device</span>
              <span className="scripture-font-picker-device-status">
                <Check aria-hidden="true" />
                Using device fonts
              </span>
            </div>
          )}
          {filteredSystemFonts.map((font) =>
            row(
              font.family,
              'system',
              font.styles.length > 0
                ? `${font.styles.length} ${font.styles.length === 1 ? 'style' : 'styles'}`
                : 'On device',
              'system',
              navIndexByKey.get(`system:system:${font.family}`)
            )
          )}
          {!normalizedQuery && <div className="scripture-font-picker-label">All Google Fonts</div>}
          {loading && (
            <div className="scripture-font-picker-status"><LoaderCircle className="animate-spin" /> Loading fonts…</div>
          )}
          {error && <div className="scripture-font-picker-status is-error">{error}</div>}
          {!loading && !error && filteredGoogleFonts.map((font) =>
            row(
              font.family,
              'google',
              font.variable ? 'Variable' : undefined,
              'google',
              navIndexByKey.get(`google:google:${font.family}`)
            )
          )}
          {!loading && !error && normalizedQuery && filteredSystemFonts.length === 0 && filteredGoogleFonts.length === 0 && (
            <div className="scripture-font-picker-status">No matching fonts.</div>
          )}
        </div>
        {(filteredGoogleFonts.length === MAX_RESULTS || filteredSystemFonts.length === MAX_RESULTS) && (
          <p className="scripture-font-picker-hint">Keep typing to narrow the complete catalog.</p>
        )}
      </PopoverContent>
      </Popover>
    </>
  )
}
