<h1 align="center">
  <a href="https://trypretty.dev">
    <img src="./docs/assets/pretty-wordmark.png" alt="Pretty" width="800">
  </a>
</h1>

<p align="center">
  <strong>A visual workspace for ideas that need more than a slide or screenshot.</strong>
</p>

<p align="center">
  <a href="https://trypretty.dev"><strong>Start a project</strong></a>
  ·
  <a href="https://github.com/lucianmocan/scripture/issues">Report a bug or request a feature</a>
  ·
  <a href="./LICENSE">GPL-3.0</a>
</p>

## One canvas for the whole idea

Pretty is a desktop workspace for making design boards, presentations, lessons, and visual explanations. Put writing, images, and code on the same editable canvas, arrange them to fit the story, and export the finished pages as PNG or PDF.

Pretty is made for designers, people preparing presentations, educators, and engineers. Code has its own tools when you need them, alongside the same text, image, layout, and page controls used throughout the workspace.

<table>
  <tr>
    <td width="33%" align="center">
      <img src="public/showcase/museum-cover.webp" alt="Museum after hours presentation cover, with Earth above the Moon" width="100%">
      <strong>Presentations</strong><br>
      <sub>A three-slide pitch for an evening at a space museum.<br>Earthrise photo: NASA / Bill Anders.</sub>
    </td>
    <td width="33%" align="center">
      <img src="public/showcase/rindwave-citrus-lineup-v11.webp" alt="Three Rindwave soda cans in a color and packaging board" width="100%">
      <strong>Design boards</strong><br>
      <sub>Packaging and campaign directions for a fictional soda.</sub>
    </td>
    <td width="33%" align="center">
      <img src="public/showcase/array-probes-result.webp" alt="A visual comparison of linear and binary search probe counts" width="100%">
      <strong>Visual explanations</strong><br>
      <sub>A small, reproducible study comparing two search methods.</sub>
    </td>
  </tr>
</table>

The examples on [Pretty's home page](https://trypretty.dev) open as editable copies. Use one to see how a project is put together, or start with a blank page.

## How a project comes together

1. **Start with a page or a few pages.** Choose a blank canvas or a starter layout, then add pages as the idea grows.
2. **Bring the pieces together.** Add and edit text, images, code, and frames. Move and resize them directly on the canvas, or use a flexible layout when you want items to line up.
3. **Make the important parts clear.** For code, choose a language and theme, show line numbers, highlight or compare lines, and add callouts. For any project, use page history to preview an earlier version and restore it without losing the later history.
4. **Share a file.** Export a PNG or the full document as a multi-page PDF.

## A few things to know

- **Pretty is designed for desktop browsers.** The editor is not optimized for phone-sized screens.
- **Your work saves in this browser.** Documents and their pages are stored locally; there is no account, cloud sync, or live collaboration.
- **Keep an export if you need a portable copy.** Clearing browser site data removes locally saved projects. Work on `localhost` is separate from work on `trypretty.dev`.
- **The canvas is editable.** Text, images, code, and layouts remain separate pieces you can change later instead of becoming one flattened screenshot.

## Useful shortcuts

Shortcuts use <kbd>⌘</kbd> on macOS and <kbd>Ctrl</kbd> on Windows and Linux.

| Action | Shortcut |
| --- | --- |
| Undo / redo | <kbd>⌘ Z</kbd> / <kbd>⌘ ⇧ Z</kbd> |
| Duplicate selection | <kbd>⌘ D</kbd> |
| Delete selection | <kbd>Delete</kbd> or <kbd>Backspace</kbd> |
| Nudge selection | Arrow keys |
| Nudge by 10 px | <kbd>Shift</kbd> + arrow key |
| Select all sibling layers | <kbd>⌘ A</kbd> |
| Enter or leave text editing | <kbd>Enter</kbd> / <kbd>Escape</kbd> |
| Pan the canvas | Hold <kbd>Space</kbd> and drag, or drag with the middle mouse button |
| Zoom in / out / reset | <kbd>⌘ +</kbd> / <kbd>⌘ -</kbd> / <kbd>⌘ 0</kbd> |

## For developers

Pretty is an open-source TypeScript app built with Next.js. The editor uses React, Tiptap and ProseMirror for text, and Yjs with IndexedDB for local document storage. Shiki powers code highlighting. PNG and PDF exports run in the browser; PDF page import uses MuPDF.js.

### Run locally

Use Node.js 22.15 or newer. From the repository root:

```bash
git clone https://github.com/lucianmocan/scripture.git
cd scripture
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). For Docker development, run:

```bash
docker compose up --build
```

### Checks and builds

| Command | Purpose |
| --- | --- |
| `npm test` | Run the unit tests |
| `npm run test:e2e` | Run the Playwright browser tests |
| `npm run lint` | Check the code with ESLint |
| `npm run build` | Create a production build |
| `npm start` | Serve the production build |

If Playwright has no browser installed, run `npx playwright install chromium` before the browser tests.

### Contributing

Bug reports, focused fixes, and feature proposals are welcome. For a larger change, open an [issue](https://github.com/lucianmocan/scripture/issues) first. When changing behavior, include a regression test and run the relevant checks. Keep the local-first storage model in mind: documents belong to the browser where they were created.

### License and third-party notices

Pretty's source code is licensed under the [GNU General Public License, version 3](./LICENSE).

PDF page import uses the unmodified MuPDF.js package under the [GNU Affero General Public License, version 3 or later](./LICENSES/AGPL-3.0.txt). It reads selected source PDFs and converts their pages to SVG; Pretty creates exported PDFs separately with `pdf-lib`. Client-side background removal uses the unmodified IMG.LY `@imgly/background-removal` package under the GNU Affero General Public License, version 3. See [Third-party notices](./THIRD_PARTY_NOTICES.md) for attribution, upstream source, and corresponding-source information.

<p align="center">
  The Pretty wordmark is set in <a href="https://fonts.google.com/specimen/Luckiest+Guy">Luckiest Guy</a>.
</p>
