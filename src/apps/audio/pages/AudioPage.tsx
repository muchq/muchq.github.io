import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import Navigation from '@/shared/components/Navigation'
import { PLUGINS, clipUrl, type Plugin } from '../catalog'
import { REPO_URL, fetchReleases, type Release, type Releases, type System, type SystemReleases } from '../releases'
import { useClip } from '../useClip'
import styles from './AudioPage.module.css'

/** The app's release tag prefix, and its directory in MoonBase. */
const INSTALLER = 'installer_mac'

const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })

const SYSTEMS: Array<[System, string]> = [
  ['mac', 'Mac'],
  ['linux', 'Linux'],
]

const WANTED: Record<string, System[]> = {
  [INSTALLER]: ['mac'],
  ...Object.fromEntries(PLUGINS.map(p => [p.id, SYSTEMS.map(([system]) => system)])),
}

// GitHub's own list until the file is known. Its search needs the quoted name:
// it finds nothing for "installer_mac".
const downloadUrl = (name: string, release?: Release) =>
  release?.downloadUrl ?? `${REPO_URL}/releases?q=${encodeURIComponent(`"${name}"`)}`

// Takes the same room whether or not the release is known.
const About = ({ name, release }: { name: string; release?: Release }) => (
  <>
    <p className={styles.meta}>
      {release
        ? `${release.version}${release.beta ? ' beta' : ''} · ${day(release.publishedAt)} · ${megabytes(release.size)}`
        : 'From GitHub Releases'}
    </p>
    <p className={styles.links}>
      {release ? (
        <a href={release.notesUrl} aria-label={`${name} release notes`}>
          Release notes
        </a>
      ) : (
        '\u00a0'
      )}
      {release?.checksumUrl && (
        <a href={release.checksumUrl} aria-label={`${name} checksum`}>
          Checksum
        </a>
      )}
    </p>
  </>
)

const Source = ({ id, name }: { id: string; name: string }) => (
  <a href={`${REPO_URL}/tree/main/domains/media/apps/${id}`} aria-label={`${name} source`}>
    Source
  </a>
)

interface EntryProps {
  plugin: Plugin
  releases?: SystemReleases
  clip: ReturnType<typeof useClip>
}

const PluginEntry = ({ plugin, releases, clip: { playing, toggle } }: EntryProps) => {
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
        <div className={styles.clips} role="group" aria-label={`Hear ${name}`}>
          {plugin.clips.map(clip => {
            const src = clipUrl(id, clip)
            const on = playing === src
            return (
              <button key={clip} type="button" onClick={() => toggle(src)} aria-label={`${on ? 'Stop' : 'Play'} ${name} ${clip}`}>
                <svg viewBox="0 0 10 10" aria-hidden="true">
                  <path d={on ? 'M1 1h8v8H1z' : 'M1 0l9 5-9 5z'} />
                </svg>
                {clip}
              </button>
            )
          })}
        </div>
        <ul className={styles.systems}>
          {SYSTEMS.map(([system, label]) => (
            <li key={system}>
              <a
                className={styles.package}
                href={downloadUrl(name, releases?.[system])}
                aria-label={`Download ${name} for ${label}`}
              >
                For {label}
              </a>
              <div>
                <About name={`${name} for ${label}`} release={releases?.[system]} />
              </div>
            </li>
          ))}
        </ul>
        <p className={styles.links}>
          <Source id={id} name={name} />
        </p>
      </div>
    </article>
  )
}

const AudioPage = () => {
  const { hash } = useLocation()
  const [releases, setReleases] = useState<Releases>(new Map())
  const clip = useClip()

  useEffect(() => {
    void fetchReleases(WANTED, setReleases)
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
          <p>Synths, drums and effects for your DAW. Free, for Mac and Linux.</p>
        </header>
        <section className={`${styles.installer} ${styles.words}`} aria-labelledby="installer-name">
          <h2 id="installer-name">MuchQ Installer</h2>
          <p>A Mac app that installs, updates and removes them all. On Linux, download each one below.</p>
          <a className={styles.download} href={downloadUrl('MuchQ Installer', releases.get(INSTALLER)?.mac)}>
            Download MuchQ Installer
          </a>
          <About name="MuchQ Installer" release={releases.get(INSTALLER)?.mac} />
          <p className={styles.links}>
            <Source id={INSTALLER} name="MuchQ Installer" />
          </p>
        </section>
        {PLUGINS.map(plugin => (
          <PluginEntry key={plugin.id} plugin={plugin} releases={releases.get(plugin.id)} clip={clip} />
        ))}
        <section className={styles.help}>
          <h2>What you need</h2>
          <dl className={styles.needs}>
            <dt>Mac</dt>
            <dd>VST3 and Audio Unit, for macOS 26 or later on Apple silicon.</dd>
            <dt>Linux</dt>
            <dd>VST3 on x86_64, from Ubuntu 22.04 or Debian 12 on.</dd>
          </dl>
          <h2>Installing on a Mac</h2>
          <p>
            Unzip MuchQ Installer, move it to your Applications folder and open it. Install the plug-ins you want, then
            restart your DAW to load them.
          </p>
          <p>
            Or download a plug-in on its own above. Open the package and follow it. It installs both formats for you
            alone, without a password. Then restart your DAW.
          </p>
          <h2>Installing on Linux</h2>
          <p>
            Unpack the download into <code>~/.vst3</code>, then rescan in your DAW. In a terminal, with the
            download’s name for <code>FILE</code>:
          </p>
          <pre>
            <code>mkdir -p ~/.vst3 && tar -xzf FILE -C ~/.vst3</code>
          </pre>
          <p>
            To update, do the same with the new version. The plug-ins need X11 or XWayland, FreeType and Fontconfig,
            which desktops already have.
          </p>
          <h2>Removing on a Mac</h2>
          <p>
            Choose the plug-in in MuchQ Installer and click Remove, then restart your DAW. Your presets stay.
          </p>
          <p>
            Without the app, press ⇧⌘G in Finder and paste <code>~/Library/Audio/Plug-Ins</code>. Delete the plug-in from{' '}
            <code>VST3</code> and <code>Components</code>, then restart your DAW.
          </p>
          <h2>Removing on Linux</h2>
          <p>
            Delete the plug-in from <code>~/.vst3</code>, then rescan in your DAW. Your presets stay.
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
