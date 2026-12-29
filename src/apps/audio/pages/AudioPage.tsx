import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import Navigation from '@/shared/components/Navigation'
import { PLUGINS, type Plugin } from '../catalog'
import { REPO_URL, fetchReleases, type PluginRelease } from '../releases'
import styles from './AudioPage.module.css'

const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })

const PluginEntry = ({ plugin, release }: { plugin: Plugin; release?: PluginRelease }) => {
  const { id, name, image } = plugin
  return (
    <article id={id} className={styles.entry} aria-labelledby={`${id}-name`}>
      <img
        className={styles.picture}
        src={image.src}
        width={image.width}
        height={image.height}
        alt={image.alt}
        loading="lazy"
      />
      <div className={styles.words}>
        <p className={styles.kind}>{plugin.kind}</p>
        <h2 id={`${id}-name`}>{name}</h2>
        <p>{plugin.description}</p>
        {/* GitHub's own list until the package is known. Both states take the same room. */}
        <a className={styles.download} href={release?.downloadUrl ?? `${REPO_URL}/releases?q=${id}`}>
          Download {name}
        </a>
        <p className={styles.meta}>
          {release
            ? `${release.version}${release.beta ? ' beta' : ''} · ${day(release.publishedAt)} · ${megabytes(release.size)}`
            : 'From GitHub Releases'}
        </p>
        <p className={styles.links}>
          {release && (
            <a href={release.notesUrl} aria-label={`${name} release notes`}>
              Release notes
            </a>
          )}
          {release?.checksumUrl && (
            <a href={release.checksumUrl} aria-label={`${name} checksum`}>
              Checksum
            </a>
          )}
          <a href={`${REPO_URL}/tree/main/domains/media/apps/${id}`} aria-label={`${name} source`}>
            Source
          </a>
        </p>
      </div>
    </article>
  )
}

const AudioPage = () => {
  const { hash } = useLocation()
  const [releases, setReleases] = useState<Map<string, PluginRelease>>(new Map())

  useEffect(() => {
    void fetchReleases(
      PLUGINS.map(p => p.id),
      setReleases
    )
  }, [])

  // The browser looks for the anchor before React has rendered it.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash])

  return (
    <div className={styles.page}>
      <Navigation appName="Audio" />
      <main className={styles.content}>
        <header className={styles.header}>
          <h1>Audio plug-ins</h1>
          <p>
            Synths, drums and a limiter for your DAW. Free, as VST3 and Audio Unit, for macOS 26 or later on Apple
            silicon.
          </p>
        </header>
        {PLUGINS.map(plugin => (
          <PluginEntry key={plugin.id} plugin={plugin} release={releases.get(plugin.id)} />
        ))}
        <section className={styles.help}>
          <h2>Installing</h2>
          <p>
            Open the package and follow it. It installs both formats for you alone, without a password. Restart your
            DAW to load the plug-in.
          </p>
          <h2>Removing</h2>
          <p>
            In Finder, press ⇧⌘G and paste <code>~/Library/Audio/Plug-Ins</code>. Delete the plug-in from{' '}
            <code>VST3</code> and <code>Components</code>, then restart your DAW. Your presets stay.
          </p>
          <h2>Something wrong?</h2>
          <p>
            <a href={`${REPO_URL}/issues/new`}>Report a bug</a> on GitHub.
          </p>
        </section>
      </main>
    </div>
  )
}

export default AudioPage
