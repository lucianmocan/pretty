'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowRight, MoveUpRight, Moon, Sun } from 'lucide-react'
import { Tabs } from 'radix-ui'
import { Button } from '@/components/ui/button'
import { PendingRouteLoading } from '@/components/layout/route-loading'
import { setAppTheme, useAppTheme } from '@/lib/app-preferences'
import { createDocument } from '@/lib/documents/manifest'
import { EXAMPLE_PROJECTS, GRAPEFRUIT_CUTOUT, type ExampleProjectId } from '@/lib/documents/example-catalog'
import styles from './landing.module.css'

export default function PrettyHomePage() {
  const router = useRouter()
  const theme = useAppTheme()
  const [systemDark, setSystemDark] = useState(false)
  const [creating, setCreating] = useState<ExampleProjectId | 'blank' | null>(null)
  const [error, setError] = useState<{ section: 'hero' | 'examples'; message: string } | null>(null)

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystemDark(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  const isDark = theme === 'dark' || (theme === 'system' && systemDark)

  async function openProject(example?: ExampleProjectId) {
    if (creating) return
    setCreating(example ?? 'blank')
    setError(null)
    try {
      if (example) {
        const { createExampleProject } = await import('@/lib/documents/create-example-project')
        const document = await createExampleProject(example)
        router.push(`/doc/${document.id}`)
      } else {
        const document = await createDocument()
        router.push(`/doc/${document.id}?new=1`)
      }
    } catch (cause) {
      setCreating(null)
      setError({ section: example ? 'examples' : 'hero', message: cause instanceof Error ? cause.message : 'Could not create a project.' })
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <header className={styles.header}>
          <Link href="/" className={styles.wordmark} aria-label="Pretty home">Pretty</Link>
          <nav aria-label="Main navigation">
            <a href="#examples" className={styles.examplesLink}>Examples</a>
            <Link href="/dashboard">
              Open workspace <MoveUpRight aria-hidden="true" />
              <PendingRouteLoading label="Opening workspace…" />
            </Link>
          </nav>
        </header>

        <main>
          <section className={styles.hero} aria-labelledby="landing-heading">
            <h1 id="landing-heading"><span>Make your</span>{' '}<span>ideas <em>visible.</em></span></h1>
            <div className={styles.heroDetail}>
              <p>Design a board, build a presentation, or explain an idea on a flexible canvas for text, images, and code.</p>
              <div className={styles.actions}>
                <Button className={styles.primary} size="lg" onClick={() => void openProject()} disabled={creating !== null}>
                  {creating === 'blank' ? 'Opening project…' : 'Start a project'}
                  <ArrowRight aria-hidden="true" />
                </Button>
                <a href="#examples">See examples <ArrowDown aria-hidden="true" /></a>
              </div>
              {error?.section === 'hero' && <p className={styles.error} role="alert">{error.message}</p>}
            </div>
          </section>

          <section id="examples" className={styles.showcase} aria-label="Example projects">
            <Tabs.Root defaultValue={EXAMPLE_PROJECTS[0].id}>
              <Tabs.List className={styles.tabs} aria-label="Explore example projects">
                {EXAMPLE_PROJECTS.map((example) => (
                  <Tabs.Trigger key={example.id} value={example.id} className={styles.tab}>{example.label}</Tabs.Trigger>
                ))}
              </Tabs.List>
              {EXAMPLE_PROJECTS.map((example, index) => (
                <Tabs.Content key={example.id} value={example.id} className={styles.example}>
                  <ul className={styles.art}>
                    {example.previews.map((preview, previewIndex) => (
                      <li key={preview.src}>
                        <a className={styles.preview} href={preview.src} target="_blank" rel="noopener noreferrer" aria-label={`View ${preview.label} full size`}>
                          <Image
                            src={preview.src}
                            alt={preview.alt}
                            width={3840}
                            height={2160}
                            quality={90}
                            sizes="(max-width: 680px) 80vw, (max-width: 1400px) 31vw, 480px"
                            loading={index === 0 ? 'eager' : 'lazy'}
                            fetchPriority={index === 0 && previewIndex === 0 ? 'high' : undefined}
                          />
                        </a>
                        <div className={styles.previewCaption}>
                          <span>{preview.label}<MoveUpRight aria-hidden="true" /></span>
                          {'credit' in preview && (
                            <a href={preview.credit.url} target="_blank" rel="noopener noreferrer" aria-label={`${preview.credit.name} source for ${preview.label}`}>
                              {preview.credit.name}
                            </a>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                  <div className={styles.exampleCaption}>
                    <div>
                      <h2>{example.name}</h2>
                      <p>{example.description}</p>
                    </div>
                    <Button className={styles.secondary} variant="outline" size="lg" onClick={() => void openProject(example.id)} disabled={creating !== null}>
                      {creating === example.id ? 'Making your copy…' : 'Use this example'}
                      <ArrowRight aria-hidden="true" />
                    </Button>
                  </div>
                </Tabs.Content>
              ))}
            </Tabs.Root>
            {error?.section === 'examples' && <p className={styles.error} role="alert">{error.message}</p>}
          </section>

          <section className={styles.overview} aria-labelledby="landing-workflow">
            <div className={styles.overviewCopy}>
              <h2 id="landing-workflow">From first draft to ready to share.</h2>
              <ul>
                <li><strong>Arrange freely.</strong> Place text, images, and code on the canvas. Add pages as the idea grows.</li>
                <li><strong>Pick up where you left off.</strong> Work saves in this browser, and Version History brings earlier versions back.</li>
                <li><strong>Share the result.</strong> Export a PNG or a multi-page PDF.</li>
              </ul>
            </div>
            <figure>
              <Image
                src="/showcase/rindwave-bite-back-v6-editor.jpg"
                width={2880}
                height={1800}
                quality={90}
                sizes="(max-width: 850px) 92vw, (max-width: 1280px) 55vw, 700px"
                alt="The Pretty workspace with the Rindwave launch ad on the canvas, layers on the left, and editing controls on the right."
                className={styles.workspace}
              />
              <figcaption className={styles.workspaceCredit}>
                <a href={GRAPEFRUIT_CUTOUT.credit.url} target="_blank" rel="noopener noreferrer">{GRAPEFRUIT_CUTOUT.credit.name}</a>
              </figcaption>
            </figure>
          </section>
        </main>

        <footer className={styles.footer}>
          <p>Free and open source. No account needed.</p>
          <div>
            <a href="https://github.com/lucianmocan/scripture" target="_blank" rel="noopener noreferrer">GitHub</a>
            <a href="https://github.com/lucianmocan/scripture/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">GPL-3.0</a>
            <a href="https://github.com/lucianmocan/scripture/blob/main/THIRD_PARTY_NOTICES.md" target="_blank" rel="noopener noreferrer">Third-party licenses</a>
            <button type="button" onClick={() => setAppTheme(isDark ? 'light' : 'dark')} aria-label={`Switch to ${isDark ? 'light' : 'dark'} mode`}>
              {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}
