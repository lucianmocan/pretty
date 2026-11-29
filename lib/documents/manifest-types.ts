export type PageNumberVerticalPosition = 'top' | 'bottom'
export type PageNumberHorizontalPosition = 'left' | 'center' | 'right'
export type PageNumberNumeralStyle = 'arabic' | 'roman'

export interface PageNumberTypography {
  fontFamily: string
  fontSource: 'local' | 'google' | 'system'
  fontWeight: number
  fontStyle: 'normal' | 'italic'
  fontSize: number
  lineHeight: number
  letterSpacing: number
  textColor: string
  highlightColor: string | null
  underline: boolean
  strike: boolean
}

export interface PageNumberSettings {
  enabled: boolean
  vertical: PageNumberVerticalPosition
  horizontal: PageNumberHorizontalPosition
  numeralStyle: PageNumberNumeralStyle
  startPageId: string | null
  hiddenPageIds: string[]
  typography: PageNumberTypography
}

export interface DocumentMeta {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  /** Ordered Yjs page IDs. Legacy single-page documents use the document ID. */
  pageIds: string[]
  /** Optional display names keyed by page ID so they follow pages on reorder. */
  pageNames?: Record<string, string>
  pageNumberSettings?: PageNumberSettings
  /** Older documents without this field are unpinned. */
  pinned?: boolean
}
