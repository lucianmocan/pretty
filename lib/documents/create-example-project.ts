import * as Y from 'yjs'
import type { JSONContent } from '@tiptap/core'
import { createDocument } from '@/lib/documents/manifest'
import {
  EXAMPLE_PROJECTS,
  GRAPEFRUIT_CUTOUT,
  MUSEUM_PHOTO,
  type ExamplePhoto,
  type ExampleProjectId,
} from '@/lib/documents/example-catalog'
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

function text(
  id: string,
  content: string,
  x: number,
  y: number,
  width: number,
  style: Partial<TextBlockProps>,
  inlineFontWeight?: number,
): ExampleBlock {
  return {
    node: { id, kind: 'text', x, y, width, ...DEFAULT_TEXT_BLOCK_PROPS, ...style },
    content: {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: content.split('\n').flatMap((line, index) => [
          ...(index ? [{ type: 'hardBreak' }] : []),
          {
            type: 'text',
            text: line,
            ...(inlineFontWeight ? { marks: [{ type: 'format', attrs: { fontWeight: inlineFontWeight } }] } : {}),
          },
        ]),
      }],
    },
  }
}

function colorBlock(id: string, background: string, x: number, y: number, width: number, height: number, radius = 8): ExampleBlock {
  return { node: { ...DEFAULT_FRAME_PROPS, id, kind: 'frame', label: id, background, x, y, width, height, radius, children: [] } }
}

function photo(src: string, asset: ExamplePhoto, frame: Pick<LayoutNode, 'x' | 'y' | 'width' | 'height' | 'radius'>): ExampleBlock {
  return { node: {
    ...DEFAULT_IMAGE_BLOCK_PROPS,
    id: 'showcase-photo',
    kind: 'image',
    src,
    alt: asset.alt,
    intrinsicWidth: asset.width,
    intrinsicHeight: asset.height,
    ...frame,
  } }
}

type ExamplePages = [ExamplePage, ExamplePage, ExamplePage]

function rindwaveCampaign(grapefruitSrc: string): ExamplePages {
  const plum = '#351729'
  const pink = '#ff819e'
  const lime = '#edfc67'
  const cream = '#fff0b7'
  const display = { textFontWeight: 900, textLineHeight: 0.88, textLetterSpacing: -7, textColor: plum }
  const silver = 'linear-gradient(90deg, #958a97, #fef9f4 24%, #c0b9c0 72%, #716778)'

  function can(x: number, y: number, variant: {
    label: string
    color: string
    ink?: string
    id: string
    brandFontSize?: number
    brandLetterSpacing?: number
    brandInset?: number
    brandWidth?: number
  }): ExampleBlock[] {
    const { label, color, ink = plum, id, brandFontSize = 91, brandLetterSpacing = -5, brandInset = 21, brandWidth = 241 } = variant
    return [
      colorBlock(`${id} lid`, silver, x + 13, y, 244, 45, 22),
      colorBlock(`${id} pull tab`, '#756a7c', x + 102, y + 7, 65, 13, 10),
      colorBlock(`${id} base`, silver, x + 12, y + 445, 246, 50, 23),
      colorBlock(`${id} body`, `linear-gradient(90deg, ${color} 0%, #ffffff 28%, ${color} 78%, #748033 100%)`, x, y + 26, 270, 452, 37),
      text(`${id} brand`, 'RIND\nWAVE', x + brandInset, y + 92, brandWidth, { ...display, textFontWeight: 900, textFontSize: brandFontSize, textLetterSpacing: brandLetterSpacing, textColor: ink }, 900),
      colorBlock(`${id} stripe one`, ink, x + 25, y + 274, 217, 5, 2),
      colorBlock(`${id} stripe two`, ink, x + 25, y + 286, 217, 5, 2),
      text(`${id} flavor`, label, x + 25, y + 318, 222, { textFontSize: 25, textFontWeight: 730, textColor: ink }),
      text(`${id} volume`, '330 mL', x + 25, y + 387, 215, { textFontSize: 22, textFontWeight: 600, textColor: ink }),
    ]
  }

  return [
    {
      name: 'Launch ad',
      background: pink,
      blocks: [
        colorBlock('Citrus color field', lime, 653, 70, 548, 548, 274),
        colorBlock('Large bubble', cream, 746, 146, 49, 49, 25),
        colorBlock('Small bubble', cream, 801, 98, 19, 19, 10),
        colorBlock('Can shadow', '#ac872b', 799, 582, 335, 37, 19),
        ...can(868, 108, { id: 'hero can', label: 'Pink grapefruit', color: lime }),
        photo(grapefruitSrc, GRAPEFRUIT_CUTOUT, { x: 589, y: 345, width: 313, height: 299 }),
        text('headline', 'BITE\nBACK', 58, 210, 630, { ...display, textFontSize: 169 }),
        text('photo-credit', `Photo · ${GRAPEFRUIT_CUTOUT.credit.name}`, 589, 653, 313, { textFontSize: 17, textFontWeight: 400, textLetterSpacing: 0.2, textColor: '#652f44' }),
      ],
    },
    {
      name: 'Packaging',
      background: '#f1eadb',
      blocks: [
        colorBlock('Grapefruit color field', lime, 95, 143, 320, 320, 160),
        colorBlock('Orange color field', '#ffb06b', 480, 143, 320, 320, 160),
        colorBlock('Yuzu color field', '#d5e6af', 865, 143, 320, 320, 160),
        ...can(120, 100, { id: 'grapefruit can', label: 'Pink grapefruit', color: lime }),
        ...can(505, 100, { id: 'blood orange can', label: 'Blood orange', color: '#ffb06b' }),
        ...can(890, 100, { id: 'yuzu can', label: 'Lemon yuzu', color: '#d5e6af' }),
      ],
    },
    {
      name: 'Sour Hour ad',
      background: '#e2b541',
      blocks: [
        text('headline', '5:30\nFEELING', 65, 245, 617, { ...display, textFontSize: 121 }),
        colorBlock('Sour Hour art board', plum, 652, 28, 600, 646, 10),
        colorBlock('Sour Hour sun', '#ff819e', 714, 74, 470, 470, 235),
        colorBlock('Soda splash', '#ffb06b', 766, 320, 368, 238, 119),
        colorBlock('Glass shadow', '#21101b', 704, 558, 480, 24, 12),
        colorBlock('Pink soda', 'linear-gradient(180deg, #ffaf8a, #f34e69)', 734, 293, 177, 177, 7),
        colorBlock('Soda glass left', cream, 715, 225, 18, 261, 8),
        colorBlock('Soda glass right', cream, 912, 225, 18, 261, 8),
        colorBlock('Soda glass base', cream, 724, 468, 197, 18, 8),
        colorBlock('Soda surface', '#fff0b7', 734, 278, 177, 18, 8),
        colorBlock('Glass rim', cream, 704, 217, 237, 18, 9),
        colorBlock('Glass highlight', '#ffffff', 737, 240, 7, 82, 4),
        colorBlock('Ice one', '#fff0b7', 759, 232, 52, 48, 10),
        colorBlock('Ice two', '#fff0b7', 826, 241, 52, 46, 10),
        colorBlock('Straw', '#edfc67', 867, 130, 14, 164, 7),
        ...[
          [756, 343, 13], [868, 364, 11], [791, 418, 10], [856, 445, 13],
        ].map(([x, y, size], index) => colorBlock(`Fizz bubble ${index + 1}`, cream, x, y, size, size, size / 2)),
        ...can(954, 92, { id: 'sour hour can', label: 'Pink grapefruit', color: lime }),
      ],
    },
  ]
}

function museumDeck(imageSrc: string): ExamplePages {
  const navy = '#152142'
  const cobalt = '#173abc'
  const gold = '#f6cf53'
  return [
    {
      name: 'Cover',
      background: cobalt,
      blocks: [
        text('event-type', 'FRIDAY EVENING PROGRAM', 77, 104, 525, { textFontSize: 22, textFontWeight: 600, textLetterSpacing: 2, textColor: gold }),
        text('heading', 'Museum\nafter hours.', 70, 196, 560, { ...title, textFontSize: 101, textColor: '#ffffff' }),
        text('subtitle', 'An evening of space history\nand stargazing.', 77, 465, 520, { textFontSize: 33, textColor: '#e5ecff' }),
        photo(imageSrc, MUSEUM_PHOTO, { x: 650, y: 109, width: 552, height: 414, radius: 6 }),
        text('photo-credit', MUSEUM_PHOTO.credit.name, 650, 541, 552, { textFontSize: 22, textColor: '#e5ecff' }),
      ],
    },
    {
      name: 'Schedule',
      background: '#e7eeff',
      blocks: [
        text('schedule', 'SCHEDULE', 81, 104, 510, { textFontSize: 22, textFontWeight: 600, textLetterSpacing: 2, textColor: cobalt }),
        text('heading', 'One night,\nthree stops.', 74, 217, 552, { ...title, textFontSize: 89, textColor: navy }),
        ...[
          { time: '18:30', activity: 'Apollo gallery' },
          { time: '19:15', activity: 'Curator talk' },
          { time: '20:30', activity: 'Stargazing' },
        ].flatMap(({ time, activity }, index) => {
          const y = 192 + index * 123
          return [
            text(`time-${index}`, time, 662, y, 114, { textFontSize: 37, textFontWeight: 650, textColor: cobalt }),
            text(`activity-${index}`, activity, 804, y, 390, { textFontSize: 37, textColor: navy }),
            colorBlock(`Rule ${index + 1}`, '#bbc9ee', 662, y + 77, 533, 3),
          ]
        }),
      ],
    },
    {
      name: 'Pilot',
      background: gold,
      blocks: [
        text('proposal', 'PILOT PROPOSAL', 81, 104, 500, { textFontSize: 22, textFontWeight: 650, textLetterSpacing: 2, textColor: navy }),
        text('heading', 'Start with\none Friday.', 73, 205, 620, { ...title, textFontSize: 110, textColor: navy }),
        colorBlock('Divider', navy, 701, 218, 4, 255),
        text('tickets', 'Cap the pilot at\n120 tickets.', 747, 226, 450, { textFontSize: 40, textFontWeight: 600, textColor: navy }),
        text('feedback', 'Ask visitors what\nbrought them in.', 747, 369, 450, { textFontSize: 40, textColor: navy }),
      ],
    },
  ]
}

function code(
  lines: readonly string[],
  filename: string,
  frame: Pick<LayoutNode, 'x' | 'y' | 'width' | 'height'>,
  highlightLines: Array<[number, number]> = [],
): ExampleBlock {
  const theme = 'github-light'
  return {
    node: {
      ...DEFAULT_CODE_BLOCK_PROPS,
      id: 'study-code',
      kind: 'code',
      ...frame,
      language: 'typescript',
      theme,
      themeBackground: THEME_PREVIEWS[theme].bg,
      themeLineNumberForeground: THEME_PREVIEWS[theme].lineNumber,
      filename,
      chromeStyle: 'vscode-tab',
      showLineNumbers: true,
      lineHeight: 1.32,
      highlightLines,
    },
    content: {
      type: 'doc',
      content: [{
        type: 'annotatedCodeBlock',
        attrs: { language: 'typescript' },
        content: [{ type: 'text', text: lines.join('\n'), marks: [{ type: 'format', attrs: { fontSize: '21px' } }] }],
      }],
    },
  }
}

function searchStudy(): ExamplePages {
  const ink = '#202b3a'
  const paper = '#f6f4eb'
  const teal = '#11675e'
  const label = { textFontSize: 20, textFontWeight: 650, textLetterSpacing: 2 }
  const heading = { ...title, textFontSize: 73, textColor: ink }
  const body = { textFontSize: 31, textColor: ink }
  return [
    {
      name: 'Question',
      background: '#182b37',
      blocks: [
        text('section', 'RESEARCH QUESTION', 70, 79, 500, { ...label, textColor: '#a4d9cb' }),
        text('heading', 'Probe counts\nin sorted arrays', 64, 156, 524, { ...heading, textFontSize: 66, textColor: '#f5f2e8' }),
        text('question', 'How many entries does a search read as the array grows?', 70, 351, 483, { ...body, textColor: '#f5f2e8' }),
        colorBlock('Divider', '#6f9b98', 70, 477, 474, 2),
        text('definition', 'One probe = one array entry read.', 70, 511, 482, { textFontSize: 26, textColor: '#b9cece' }),
        text('baseline', 'Baseline · Linear scan', 604, 119, 606, { textFontSize: 33, textFontWeight: 550, textColor: '#f5f2e8' }),
        code([
          'function linear(a: number[], key: number) {',
          '  for (let i = 0; i < a.length; i++) {',
          '    if (a[i] === key) return i + 1',
          '  }',
          "  throw Error('Key absent')",
          '}',
        ], 'linear.ts', { x: 604, y: 183, width: 606, height: 274 }, [[3, 3]]),
        text('baseline-note', 'Read entries from left to right.', 604, 487, 608, { textFontSize: 26, textColor: '#b9cece' }),
      ],
    },
    {
      name: 'Method',
      background: paper,
      blocks: [
        text('section', 'METHOD', 70, 79, 488, { ...label, textColor: teal }),
        text('heading', 'Binary search', 64, 153, 515, heading),
        text('strategy', 'Read the midpoint.\nKeep the half that can\ncontain the key.', 70, 274, 445, body),
        colorBlock('Divider', '#afc7bf', 70, 443, 432, 2),
        text('protocol', 'Test every key once in arrays\nof sorted, distinct integers.', 70, 478, 463, { textFontSize: 26, textColor: '#3d5654' }),
        code([
          'function binary(a: number[], key: number) {',
          '  let lo = 0, hi = a.length - 1, probes = 0',
          '  while (lo <= hi) {',
          '    const mid = Math.floor((lo + hi) / 2)',
          '    const value = a[mid]',
          '    probes++',
          '    if (value === key) return probes',
          '    if (value < key) lo = mid + 1',
          '    else hi = mid - 1',
          '  }',
          "  throw Error('Key absent')",
          '}',
        ], 'binary.ts', { x: 582, y: 112, width: 629, height: 418 }, [[5, 5]]),
        text('method-note', 'Line 5 reads one array entry per iteration.', 582, 562, 627, { textFontSize: 25, textColor: '#3d5654' }),
      ],
    },
    {
      name: 'Result',
      background: '#e4eee9',
      blocks: [
        text('section', 'RESULT', 70, 69, 500, { ...label, textColor: teal }),
        text('heading', 'Worst-case probes', 64, 107, 1138, heading),
        text('caption', 'Maximum over all successful lookups at each array size.', 70, 212, 1110, body),
        ...[
          ['Keys', 'Linear', 'Binary'],
          ['32', '32', '6'],
          ['256', '256', '9'],
          ['1,024', '1,024', '11'],
        ].flatMap((row, index) => {
          const y = 308 + index * 67
          return [
            ...row.map((value, column) => text(`cell-${index}-${column}`, value, 70 + column * 177, y, 170, {
              textFontSize: 32,
              textFontWeight: index === 0 ? 650 : 500,
              textColor: column === 2 ? teal : ink,
            })),
            colorBlock(`Row ${index + 1} divider`, '#a8c5ba', 70, y + 52, 515, index === 0 ? 3 : 2),
          ]
        }),
        text('scope', 'Counts array reads. Elapsed time was outside the study.', 70, 615, 525, { textFontSize: 23, textColor: '#3d5654' }),
        text('runner-label', 'REPRODUCE THE TABLE', 626, 287, 578, { ...label, textColor: teal }),
        code([
          'for (const n of [32, 256, 1024]) {',
          '  const a = Array.from(',
          '    { length: n }, (_, i) => i,',
          '  )',
          '  const worst = (find: typeof linear) =>',
          '    Math.max(...a.map(key => find(a, key)))',
          '  const scan = worst(linear)',
          '  console.log(n, scan, worst(binary))',
          '}',
        ], 'experiment.ts', { x: 626, y: 325, width: 585, height: 322 }),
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

async function fetchExamplePhoto(asset: ExamplePhoto) {
  const response = await fetch(asset.src)
  if (!response.ok) throw new Error('Could not load the example photograph.')
  return response.blob()
}

/** Start an independent local document from the landing page's example. */
export async function createExampleProject(id: ExampleProjectId) {
  const example = EXAMPLE_PROJECTS.find((project) => project.id === id)
  if (!example) throw new Error('This example is no longer available.')

  const photos = id === 'design-board'
    ? [await fetchExamplePhoto(GRAPEFRUIT_CUTOUT)]
    : id === 'presentation' ? [await fetchExamplePhoto(MUSEUM_PHOTO)] : []

  return withStagedImages(async (stage) => {
    const [first, ...rest] = id === 'design-board'
      ? rindwaveCampaign(await stage(photos[0]))
      : id === 'presentation' ? museumDeck(await stage(photos[0])) : searchStudy()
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
