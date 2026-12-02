export const GRAPEFRUIT_CUTOUT = {
  src: '/showcase/rindwave-grapefruit-cutout.webp',
  width: 2000,
  height: 1912,
  alt: 'A cut pink grapefruit half',
  credit: { name: 'Evan-Amos', url: 'https://commons.wikimedia.org/wiki/File:Grapefruit-Whole-%26-Split.jpg' },
} as const

export const MUSEUM_PHOTO = {
  src: '/showcase/museum-earthrise.jpg',
  width: 2400,
  height: 1800,
  alt: 'Earth rises above the Moon’s horizon during Apollo 8',
  credit: { name: 'NASA / Bill Anders', url: 'https://science.nasa.gov/resource/apollo-8s-iconic-earthrise/' },
} as const

export type ExamplePhoto = typeof GRAPEFRUIT_CUTOUT | typeof MUSEUM_PHOTO

export const EXAMPLE_PROJECTS = [
  {
    id: 'presentation',
    label: 'Presentation',
    name: 'Museum after hours',
    description: 'Pitch an evening of space history and stargazing in three slides.',
    previews: [
      { src: '/showcase/museum-cover.webp', label: 'Cover', alt: 'The cobalt Museum after hours cover pairs the title with Apollo 8’s Earthrise photograph.', credit: MUSEUM_PHOTO.credit },
      { src: '/showcase/museum-schedule.webp', label: 'Schedule', alt: 'A pale blue slide lists the Apollo gallery, a curator talk, and stargazing.' },
      { src: '/showcase/museum-pilot.webp', label: 'Pilot', alt: 'A gold slide proposes testing the event on one Friday with 120 tickets.' },
    ],
  },
  {
    id: 'design-board',
    label: 'Design board',
    name: 'Rindwave Grapefruit Soda',
    description: 'Design the packaging and launch ads for a fictional soda.',
    previews: [
      { src: '/showcase/rindwave-bite-back-v6.webp', label: 'Launch ad', alt: 'A hot-pink soda ad reads Bite Back beside a lime-green Rindwave can and a photographed grapefruit half.', credit: GRAPEFRUIT_CUTOUT.credit },
      { src: '/showcase/rindwave-citrus-lineup-v11.webp', label: 'Packaging', alt: 'Three acid-green, orange, and yuzu Rindwave cans form a citrus color lineup.' },
      { src: '/showcase/rindwave-five-thirty-v10.webp', label: 'Sour Hour ad', alt: 'A golden Rindwave ad pairs a can with an editable illustration of sparkling pink soda and ice beneath the 5:30 feeling headline.' },
    ],
  },
  {
    id: 'code-walkthrough',
    label: 'Code walkthrough',
    name: 'Probe counts in sorted arrays',
    description: 'Compare two search algorithms in a reproducible three-slide study.',
    previews: [
      { src: '/showcase/array-probes-question.webp', label: 'Question', alt: 'The study asks how many array entries a search reads and shows a numbered TypeScript linear scan as a baseline.' },
      { src: '/showcase/array-probes-method.webp', label: 'Method', alt: 'The method shows the binary search implementation and highlights its single midpoint read per iteration.' },
      { src: '/showcase/array-probes-result.webp', label: 'Result', alt: 'A result table shows 1,024 worst-case probes for linear search and 11 for binary search on 1,024 keys. The script used to reproduce the table appears beside it.' },
    ],
  },
] as const

export type ExampleProjectId = (typeof EXAMPLE_PROJECTS)[number]['id']
