import * as Y from 'yjs'
import type { JSONContent } from '@tiptap/core'
import { createDocument } from '@/lib/documents/manifest'
import { EXAMPLE_PROJECTS, type ExampleProjectId } from '@/lib/documents/example-catalog'
import { withStagedImages } from '@/lib/images/staged-images'
import {
  DEFAULT_CODE_BLOCK_PROPS,
  DEFAULT_FRAME_PROPS,
  DEFAULT_IMAGE_BLOCK_PROPS,
  DEFAULT_TEXT_BLOCK_PROPS,
  type LayoutNode,
  type TextBlockProps,
} from '@/lib/layout/types'
import { THEME_PREVIEWS } from '@/lib/presets'
import { setStaticBlockContent } from '@/lib/tiptap/static-block-document'
import { blockFragmentName, deleteYDoc, storeNewPage } from '@/lib/yjs/doc-store'
import { ROOT_ID, seedRootFrame, updateNodeSize } from '@/lib/yjs/layout-store'

interface ExampleBlock {
  node: LayoutNode
  content?: JSONContent
}

interface ExamplePage {
  name: string
  background: string
  blocks: ExampleBlock[]
}

const title = { textFontWeight: 650, textLineHeight: 1.02, textLetterSpacing: -3 }
const pine = '#2d4939'
const clay = '#b6523b'
const oat = '#f3e9cf'

function text(id: string, content: string, x: number, y: number, width: number, style: Partial<TextBlockProps>): ExampleBlock {
  return {
    node: { id, kind: 'text', x, y, width, ...DEFAULT_TEXT_BLOCK_PROPS, ...style },
    content: {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: content.split('\n').flatMap((line, index) => [
          ...(index ? [{ type: 'hardBreak' }] : []),
          { type: 'text', text: line },
        ]),
      }],
    },
  }
}

function colorBlock(id: string, background: string, x: number, y: number, width: number, height: number): ExampleBlock {
  return { node: { ...DEFAULT_FRAME_PROPS, id, kind: 'frame', label: id, background, x, y, width, height, radius: 8, children: [] } }
}

function landscape(src: string, frame: Pick<LayoutNode, 'x' | 'y' | 'width' | 'height' | 'radius' | 'cropHeight'>): ExampleBlock {
  return { node: {
    ...DEFAULT_IMAGE_BLOCK_PROPS,
    id: 'farfield-landscape',
    kind: 'image',
    src,
    alt: 'Clay-red sun over pine-green hills',
    intrinsicWidth: 1536,
    intrinsicHeight: 1024,
    ...frame,
  } }
}

type ExamplePages = [ExamplePage, ExamplePage, ExamplePage]

function designBoard(imageSrc: string): ExamplePages {
  return [
    {
      name: 'Identity board',
      background: '#dceadf',
      blocks: [
        text('brand-name', 'Farfield\nWalking Club', 72, 123, 450, { ...title, textFontSize: 68, textColor: pine }),
        text('brief', 'An identity for slow Saturdays\nand long walks.', 75, 301, 408, { textFontSize: 26, textColor: pine }),
        colorBlock('Pine', pine, 75, 461, 106, 59),
        colorBlock('Clay', clay, 198, 461, 106, 59),
        colorBlock('Oat', oat, 321, 461, 106, 59),
        text('pine-label', 'Pine', 75, 530, 106, { textFontSize: 19, textColor: pine }),
        text('clay-label', 'Clay', 198, 530, 106, { textFontSize: 19, textColor: pine }),
        text('oat-label', 'Oat', 321, 530, 106, { textFontSize: 19, textColor: pine }),
        landscape(imageSrc, { x: 526, y: 96, width: 681, height: 454, radius: 12 }),
        text('poster-title', 'Take the\nlong way.', 568, 379, 430, { ...title, textFontSize: 61, textColor: oat }),
      ],
    },
    {
      name: 'Poster',
      background: pine,
      blocks: [
        landscape(imageSrc, { x: 0, y: 0, width: 1280, height: 720, cropHeight: 0.84375 }),
        text('poster-title', 'Take the\nlong way.', 82, 389, 820, { ...title, textFontSize: 108, textColor: oat }),
        text('club-name', 'Farfield Walking Club', 88, 631, 610, { textFontSize: 35, textColor: oat }),
      ],
    },
    {
      name: 'Palette',
      background: '#f6efdb',
      blocks: [
        text('heading', 'Colors from the trail.', 78, 71, 1130, { ...title, textFontSize: 83, textColor: pine }),
        colorBlock('Pine', pine, 84, 225, 359, 323),
        colorBlock('Clay', clay, 460, 225, 359, 323),
        colorBlock('Oat', oat, 836, 225, 359, 323),
        text('pine-label', 'Pine', 84, 574, 359, { textFontSize: 44, textColor: pine }),
        text('clay-label', 'Clay', 460, 574, 359, { textFontSize: 44, textColor: pine }),
        text('oat-label', 'Oat', 836, 574, 359, { textFontSize: 44, textColor: pine }),
      ],
    },
  ]
}

function workshop(): ExamplePages {
  return [
    {
      name: 'Cover',
      background: '#263d35',
      blocks: [
        text('workshop', 'Creative kickoff', 87, 84, 500, { textFontSize: 26, textFontWeight: 550, textColor: '#c8ddab' }),
        text('question', 'Start with a\nbetter question.', 82, 209, 1110, { ...title, textFontSize: 108, textColor: oat }),
        text('purpose', 'A workshop for shaping the brief', 88, 562, 850, { textFontSize: 32, textColor: oat }),
        colorBlock('Accent', '#c8ddab', 1102, 106, 90, 12),
      ],
    },
    {
      name: 'Agenda',
      background: '#f8ebd6',
      blocks: [
        text('agenda', 'Workshop agenda', 88, 84, 530, { textFontSize: 26, textFontWeight: 550, textColor: '#754233' }),
        text('time', 'The first\n15 minutes.', 81, 221, 550, { ...title, textFontSize: 86, textColor: '#263d35' }),
        text('step-1', '01   Share what we know.', 645, 188, 540, { textFontSize: 39, textColor: '#263d35' }),
        text('step-2', '02   List our assumptions.', 645, 320, 540, { textFontSize: 39, textColor: '#263d35' }),
        text('step-3', '03   Pick one question.', 645, 452, 540, { textFontSize: 39, textColor: '#263d35' }),
        colorBlock('Rule 1', '#e0c5a5', 645, 263, 545, 3),
        colorBlock('Rule 2', '#e0c5a5', 645, 395, 545, 3),
        colorBlock('Rule 3', '#e0c5a5', 645, 527, 545, 3),
      ],
    },
    {
      name: 'Next step',
      background: '#8b4236',
      blocks: [
        text('closing', 'Close the workshop', 89, 87, 760, { textFontSize: 34, textFontWeight: 550, textColor: '#ffe2cb' }),
        text('action', 'Leave with one\nthing to try.', 82, 211, 1120, { ...title, textFontSize: 108, textColor: '#fff0df' }),
        text('owner', 'Agree on who will try it and when.', 89, 561, 1060, { textFontSize: 42, textColor: '#ffe2cb' }),
      ],
    },
  ]
}

function code(content: string, y: number, height: number, highlightLines: Array<[number, number]> = []): ExampleBlock {
  return {
    node: {
      ...DEFAULT_CODE_BLOCK_PROPS,
      id: 'profile-code',
      kind: 'code',
      x: 78,
      y,
      width: 1124,
      height,
      language: 'typescript',
      theme: 'catppuccin-mocha',
      themeBackground: THEME_PREVIEWS['catppuccin-mocha'].bg,
      themeLineNumberForeground: THEME_PREVIEWS['catppuccin-mocha'].lineNumber,
      filename: 'profiles.ts',
      chromeStyle: 'vscode-tab',
      showLineNumbers: true,
      lineHeight: 1.42,
      highlightLines,
    },
    content: {
      type: 'doc',
      content: [{
        type: 'annotatedCodeBlock',
        attrs: { language: 'typescript' },
        content: [{ type: 'text', text: content, marks: [{ type: 'format', attrs: { fontSize: '39px' } }] }],
      }],
    },
  }
}

function walkthrough(): ExamplePages {
  return [
    {
      name: 'Before',
      background: '#e9e3f4',
      blocks: [
        text('heading', 'One request per profile.', 74, 69, 1130, { ...title, textFontSize: 82, textColor: '#302443' }),
        text('caption', 'Each profile waits for the one before it.', 78, 173, 1110, { textFontSize: 36, textColor: '#51465f' }),
        code('const byId = new Map()\nfor (const id of ids) {\n  byId.set(id, await getProfile(id))\n}', 262, 335),
      ],
    },
    {
      name: 'After',
      background: '#e1ede5',
      blocks: [
        text('heading', 'Fetch all profiles at once.', 74, 69, 1130, { ...title, textFontSize: 82, textColor: '#263d35' }),
        text('caption', 'Pass the whole list of IDs to one request.', 78, 173, 1110, { textFontSize: 36, textColor: '#39564b' }),
        code('const rows = await getProfiles(ids)\nconst byId = indexById(rows)', 262, 237, [[1, 1]]),
        text('note', 'Index the result by ID for fast lookups.', 78, 559, 1080, { textFontSize: 40, textFontWeight: 550, textColor: '#263d35' }),
      ],
    },
    {
      name: 'Result',
      background: '#332b4b',
      blocks: [
        text('heading', 'N → 1', 69, 70, 1090, { ...title, textFontSize: 186, textColor: '#f1eafb' }),
        text('caption', 'Network requests per batch', 84, 283, 1085, { textFontSize: 46, textColor: '#e4d6f2' }),
        code('const profile = byId.get(id)', 410, 165),
        text('note', 'Look up any profile locally.', 78, 612, 1080, { textFontSize: 37, textColor: '#e4d6f2' }),
      ],
    },
  ]
}

async function storeExamplePage(id: string, page: ExamplePage) {
  const doc = new Y.Doc()
  try {
    seedRootFrame(doc, {
      rootProps: { background: page.background, radius: 0, padding: 0, canvasSizeMode: 'slides-16-9' },
      children: page.blocks.map(({ node }) => node),
    })
    updateNodeSize(doc, ROOT_ID, { width: 1280, height: 720 })
    for (const { node, content } of page.blocks) {
      if (content) setStaticBlockContent(doc.getXmlFragment(blockFragmentName(node.id)), content)
    }
    await storeNewPage(id, doc)
  } finally {
    doc.destroy()
  }
}

/** Start an independent local document from the landing page's example. */
export async function createExampleProject(id: ExampleProjectId) {
  const example = EXAMPLE_PROJECTS.find((project) => project.id === id)
  if (!example) throw new Error('This example is no longer available.')

  let artwork: Blob | undefined
  if (id === 'design-board') {
    const response = await fetch('/showcase/farfield-landscape.jpg')
    if (!response.ok) throw new Error('Could not load the design board artwork.')
    artwork = await response.blob()
  }

  return withStagedImages(async (stage) => {
    const [first, ...rest] = artwork
      ? designBoard(await stage(artwork))
      : id === 'presentation' ? workshop() : walkthrough()
    const page = { id: crypto.randomUUID(), name: first.name }
    const storedIds: string[] = []
    try {
      await storeExamplePage(page.id, first)
      storedIds.push(page.id)
      const additionalPages = []
      for (const definition of rest) {
        const next = { id: crypto.randomUUID(), name: definition.name }
        await storeExamplePage(next.id, definition)
        storedIds.push(next.id)
        additionalPages.push(next)
      }
      return await createDocument(example.name, [page, ...additionalPages])
    } catch (error) {
      await Promise.allSettled(storedIds.map(deleteYDoc))
      throw error
    }
  })
}
