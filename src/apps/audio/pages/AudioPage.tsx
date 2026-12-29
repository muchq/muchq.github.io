import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import Navigation from '@/shared/components/Navigation'
import { PLUGINS, type Plugin } from '../catalog'
import { REPO_URL, fetchReleases, type Release } from '../releases'
import styles from './AudioPage.module.css'

/** The app's release tag prefix, and its directory in MoonBase. */
const INSTALLER = 'installer_mac'

const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })

const Download = ({ id, name, release, className }: { id: string; name: string; release?: Release; className: string }) => (
  <>
    {/* GitHub's own list until the file is known. Both states take the same room.
        Its search needs the quoted name: it finds nothing for "installer_mac". */}
    <a className={className} href={release?.downloadUrl ?? `${REPO_URL}/releases?q=${encodeURIComponent(`"${name}"`)}`}>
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
  </>
)

const PluginEntry = ({ plugin, release }: { plugin: Plugin; release?: Release }) => {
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
        <Download id={id} name={name} release={release} className={styles.package} />
      </div>
    </article>
  )
}

const AudioPage = () => {
  const { hash } = useLocation()
  const [releases, setReleases] = useState<Map<string, Release>>(new Map())

  useEffect(() => {
    void fetchReleases(
      [INSTALLER, ...PLUGINS.map(p => p.id)],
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
        <section className={`${styles.installer} ${styles.words}`} aria-labelledby="installer-name">
          <h2 id="installer-name">MuchQ Installer</h2>
          <p>A Mac app that installs, updates and removes them all.</p>
          <Download
            id={INSTALLER}
            name="MuchQ Installer"
            release={releases.get(INSTALLER)}
            className={styles.download}
          />
        </section>
        {PLUGINS.map(plugin => (
          <PluginEntry key={plugin.id} plugin={plugin} release={releases.get(plugin.id)} />
        ))}
        <section className={styles.help}>
          <h2>Installing</h2>
          <p>
            Unzip MuchQ Installer, move it to your Applications folder and open it. Install the plug-ins you want, then
            restart your DAW to load them.
          </p>
          <p>
            Or download a plug-in on its own above. Open the package and follow it. It installs both formats for you
            alone, without a password. Then restart your DAW.
          </p>
          <h2>Removing</h2>
          <p>
            Choose the plug-in in MuchQ Installer and click Remove, then restart your DAW. Your presets stay.
          </p>
          <p>
            Without the app, press ⇧⌘G in Finder and paste <code>~/Library/Audio/Plug-Ins</code>. Delete the plug-in from{' '}
            <code>VST3</code> and <code>Components</code>, then restart your DAW.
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
