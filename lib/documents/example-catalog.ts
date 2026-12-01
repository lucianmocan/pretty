export const EXAMPLE_PROJECTS = [
  {
    id: 'design-board',
    label: 'Design board',
    name: 'Farfield Walking Club',
    description: 'Build an identity with type, color, and a poster.',
    previews: [
      { src: '/showcase/farfield-board.webp', label: 'Identity board', alt: 'A Farfield Walking Club identity board with three color swatches and an illustrated walking poster.' },
      { src: '/showcase/farfield-poster.webp', label: 'Poster', alt: 'The Farfield poster reads Take the long way over a landscape of green hills.' },
      { src: '/showcase/farfield-palette.webp', label: 'Palette', alt: 'Three large Farfield palette swatches show Pine green, Clay red, and Oat cream.' },
    ],
  },
  {
    id: 'presentation',
    label: 'Presentation',
    name: 'A better creative kickoff',
    description: 'Make a three-slide deck with one idea per slide.',
    previews: [
      { src: '/showcase/kickoff-cover.webp', label: 'Cover', alt: 'The workshop cover slide reads Start with a better question.' },
      { src: '/showcase/kickoff-agenda.webp', label: 'Agenda', alt: 'The agenda slide lists three activities for the first 15 minutes.' },
      { src: '/showcase/kickoff-next-step.webp', label: 'Next step', alt: 'The final slide asks the team to leave with one thing to try and agree on who will own it.' },
    ],
  },
  {
    id: 'code-walkthrough',
    label: 'Code walkthrough',
    name: 'One request beats a loop',
    description: 'Show the problem, the change, and what it buys you.',
    previews: [
      { src: '/showcase/code-before.webp', label: 'Before', alt: 'The original TypeScript loop requests each profile separately.' },
      { src: '/showcase/code-after.webp', label: 'After', alt: 'The revised TypeScript fetches all profiles in one highlighted batch request.' },
      { src: '/showcase/code-result.webp', label: 'Result', alt: 'The loop goes from N requests to one, and a TypeScript line looks up a result locally.' },
    ],
  },
] as const

export type ExampleProjectId = (typeof EXAMPLE_PROJECTS)[number]['id']
