import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import Navigation from '@/shared/components/Navigation'
import { EFFECTS, INSTRUMENTS, JUNGLE, MODULATORS, PLUGINS, WORKSTATION, clipUrl, type Plugin } from '../catalog'
import { REPO_URL, fetchReleases, type Release, type Releases, type System, type SystemReleases } from '../releases'
import { useClip } from '../useClip'
import styles from './AudioPage.module.css'

/** The app's release tag prefix, and its directory in MoonBase. */
const INSTALLER = 'installer_mac'

/** The release tag prefix of the plug-ins in one download. */
const OFFLINE = 'offline'

const LINUX_INSTALLER = 'installer_linux'
const GET_LINUX_INSTALLER = `mkdir -p ~/.local/bin
wget -nv -O ~/.local/bin/muchq-plugins https://raw.githubusercontent.com/muchq/MoonBase/main/domains/media/apps/${LINUX_INSTALLER}/muchq-plugins
chmod +x ~/.local/bin/muchq-plugins`

const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })

const SYSTEMS: Array<[System, string]> = [
  ['mac', 'Mac'],
  ['linux', 'Linux'],
]

const WANTED: Record<string, System[]> = {
  [INSTALLER]: ['mac'],
  [OFFLINE]: ['mac', 'linux'],
  ...Object.fromEntries([...EFFECTS, ...MODULATORS, ...WORKSTATION].map(p => [p.id, ['mac', 'linux']])),
  ...Object.fromEntries(INSTRUMENTS.map(p => [p.id, ['mac', 'linux', 'macApp', 'linuxApp']])),
}

// GitHub's own list until the file is known. Its search needs the quoted name:
// it finds nothing for "installer_mac".
const downloadUrl = (name: string, release?: Release) =>
  release?.downloadUrl ?? `${REPO_URL}/releases?q=${encodeURIComponent(`"${name}"`)}`

const described = ({ version, beta, publishedAt }: Release) => `${version}${beta ? ' beta' : ''} · ${day(publishedAt)}`

// Takes the same room whether or not the release is known.
const About = ({ name, release }: { name: string; release?: Release }) => (
  <>
    <p className={styles.meta}>
      {release ? `${described(release)} · ${megabytes(release.size)}` : 'From GitHub Releases'}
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

// One release holds both apps.
const Apps = ({ name, releases }: { name: string; releases?: SystemReleases }) => (
  <div className={styles.apps}>
    <p>
      No DAW? Play it as an app for{' '}
      <a href={downloadUrl(name, releases?.macApp)} aria-label={`Download ${name} app for Mac`}>
        Mac
      </a>{' '}
      or{' '}
      <a href={downloadUrl(name, releases?.linuxApp)} aria-label={`Download ${name} app for Linux`}>
        Linux
      </a>
    </p>
    <p className={styles.meta}>{releases?.macApp ? described(releases.macApp) : 'From GitHub Releases'}</p>
  </div>
)

const Offline = ({ releases: { mac, linux } = {} }: { releases?: SystemReleases }) => {
  const at = (release?: Release) => downloadUrl('MuchQ plug-ins, offline installer', release)
  return (
    <div className={styles.apps}>
      <p>
        No internet where you make music? Get the plug-ins in one download, for{' '}
        <a href={at(mac)} aria-label="Download the offline plug-ins for Mac">
          Mac
        </a>{' '}
        or{' '}
        <a href={at(linux)} aria-label="Download the offline plug-ins for Linux">
          Linux
        </a>
        .
      </p>
      <p className={styles.meta}>
        {mac && linux ? (
          <>
            <a href={mac.notesUrl} aria-label={`${mac.version} offline download release notes`}>
              {mac.version}
            </a>{' '}
            · {megabytes(mac.size)} or {megabytes(linux.size)}
          </>
        ) : (
          'From GitHub Releases'
        )}
      </p>
    </div>
  )
}

type Clip = ReturnType<typeof useClip>

const PlayIcon = ({ on }: { on: boolean }) => (
  <svg viewBox="0 0 10 10" aria-hidden="true">
    <path d={on ? 'M1 1h8v8H1z' : 'M1 0l9 5-9 5z'} />
  </svg>
)

const TUNE = clipUrl('jungle', 'tune')

const Tune = ({ clip: { playing, toggle } }: { clip: Clip }) => (
  <button type="button" className={styles.tune} onClick={() => toggle(TUNE)}>
    <PlayIcon on={playing === TUNE} />
    {playing === TUNE ? 'Stop the jungle' : 'Play some jungle'}
  </button>
)

// Hidden on a small screen, where lazy pictures are then never fetched.
const Windows = ({ clip: { playing, toggle } }: { clip: Clip }) => (
  <div className={styles.windows} role="group" aria-label="Hear a plug-in">
    {JUNGLE.map(({ id, label }) => {
      const { name, image } = PLUGINS.find(plugin => plugin.id === id)!
      const src = clipUrl('jungle', id)
      const on = playing === src
      return (
        <button key={id} type="button" onClick={() => toggle(src)} data-on={on} aria-label={`${on ? 'Stop' : 'Play'} ${name}: ${label}`}>
          <img src={image.src} width={image.width} height={image.height} alt="" loading="lazy" />
          <span>
            <PlayIcon on={on} />
            {label}
          </span>
        </button>
      )
    })}
  </div>
)

interface EntryProps {
  plugin: Plugin
  releases?: SystemReleases
  clip: Clip
  app: boolean
}

const PluginEntry = ({ plugin, releases, clip: { playing, toggle }, app }: EntryProps) => {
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
        <h3 id={`${id}-name`}>{name}</h3>
        <p>{plugin.description}</p>
        {plugin.clips.length > 0 && (
          <div className={styles.clips} role="group" aria-label={`Hear ${name}`}>
            {plugin.clips.map(clip => {
              const src = clipUrl(id, clip)
              const on = playing === src
              return (
                <button key={clip} type="button" onClick={() => toggle(src)} aria-label={`${on ? 'Stop' : 'Play'} ${name} ${clip}`}>
                  <PlayIcon on={on} />
                  {clip}
                </button>
              )
            })}
          </div>
        )}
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
        {app && <Apps name={name} releases={releases} />}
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

  const group = (heading: string, plugins: Plugin[]) => (
    <section className={styles.group} aria-labelledby={heading.toLowerCase()}>
      <h2 id={heading.toLowerCase()}>{heading}</h2>
      {plugins.map(plugin => (
        <PluginEntry
          key={plugin.id}
          plugin={plugin}
          releases={releases.get(plugin.id)}
          clip={clip}
          app={plugins === INSTRUMENTS}
        />
      ))}
    </section>
  )

  return (
    <div className={styles.page}>
      <Navigation appName="Audio" />
      <main className={styles.content}>
        <div className={styles.top}>
          <div>
            <header className={styles.header}>
              <h1>Audio plug-ins</h1>
              <p>
                Free instruments, effects and modulators for Mac and Linux. Use your DAW, or try ours,{' '}
                <a href="#studio">MuchQ Studio</a>.
              </p>
              <Tune clip={clip} />
            </header>
            <section className={`${styles.installer} ${styles.words}`} aria-labelledby="installer-name">
              <h2 id="installer-name">MuchQ Installer</h2>
              <p>
                A Mac app that installs, updates and removes the plug-ins. On Linux, <a href="#linux">muchq-plugins</a> does the
                same from a terminal.
              </p>
              <a className={styles.download} href={downloadUrl('MuchQ Installer', releases.get(INSTALLER)?.mac)}>
                Download MuchQ Installer
              </a>
              <About name="MuchQ Installer" release={releases.get(INSTALLER)?.mac} />
              <p className={styles.links}>
                <Source id={INSTALLER} name="MuchQ Installer" />
              </p>
              <Offline releases={releases.get(OFFLINE)} />
            </section>
          </div>
          <Windows clip={clip} />
        </div>
        {group('Instruments', INSTRUMENTS)}
        {group('Effects', EFFECTS)}
        {group('Modulators', MODULATORS)}
        {group('Workstation', WORKSTATION)}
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
            Open the download, drag MuchQ Installer to your Applications folder and open it from there. Install the
            plug-ins you want, then restart your DAW to load them. For one that is still a beta, choose Beta in MuchQ
            Installer.
          </p>
          <p>
            Or download a plug-in on its own above. Open the package and follow it. It installs both formats for you
            alone, without a password. Then restart your DAW.
          </p>
          <h2 id="linux">Installing on Linux</h2>
          <p>
            <code>muchq-plugins</code> installs, updates and removes the plug-ins from a terminal. It needs Python 3.10,
            which desktops already have. To get it:
          </p>
          <pre>
            <code>{GET_LINUX_INSTALLER}</code>
          </pre>
          <p>Install the plug-ins you want by name, then rescan in your DAW:</p>
          <pre>
            <code>muchq-plugins install moono trucks</code>
          </pre>
          <p>
            For one that is still a beta, add <code>--beta</code>.
          </p>
          <p>
            If your terminal can’t find <code>muchq-plugins</code>, log out and in again. On its own, it lists every
            plug-in and what is installed. To update all that it installed:
          </p>
          <pre>
            <code>muchq-plugins update</code>
          </pre>
          <p>
            Or download a plug-in on its own above and unpack it into <code>~/.vst3</code>, with the download’s name for{' '}
            <code>FILE</code>:
          </p>
          <pre>
            <code>mkdir -p ~/.vst3 && tar -xzf FILE -C ~/.vst3</code>
          </pre>
          <p>
            <code>muchq-plugins</code> leaves alone any you unpacked yourself. To have it look after one, delete that
            from <code>~/.vst3</code> and install it again. Your presets stay.
          </p>
          <p>The plug-ins need X11 or XWayland, FreeType and Fontconfig, which desktops already have.</p>
          <p className={styles.links}>
            <Source id={LINUX_INSTALLER} name="muchq-plugins" />
          </p>
          <h2>Installing without internet</h2>
          <p>
            Get the offline download from the top of this page, and copy it across. It has no betas, and the newest
            plug-ins may not be in it yet: its release notes list what is. On a Mac, open the package, choose the plug-ins
            you want, then restart your DAW. On Linux, unpack it and run this in its folder, then rescan in your DAW:
          </p>
          <pre>
            <code>python3 muchq-plugins install --all</code>
          </pre>
          <h2>Playing without a DAW</h2>
          <p>
            The instruments are apps too, for the same systems. On a Mac, unzip the app, move it to your Applications
            folder and open it. On Linux, unpack it and run the file inside, such as <code>Moono</code>. It needs what the
            plug-ins do, and ALSA, which desktops already have.
          </p>
          <p>
            Each plays every MIDI keyboard you plug in. Without one, click its piano or use your computer’s keys.
          </p>
          <h2>Installing MuchQ Studio</h2>
          <p>
            It is for the same systems as the plug-ins. On a Mac, choose it under Apps in MuchQ Installer. On Linux, get{' '}
            <a href="#linux">muchq-plugins</a> and run this. If it says there is no plug-in called studio, get it again.
          </p>
          <pre>
            <code>muchq-plugins install studio</code>
          </pre>
          <p>
            Both update it too, and offer its betas to everyone until it has a stable version. The offline download doesn’t
            have it.
          </p>
          <p>
            Or download it above. On a Mac, unzip it, move it to your Applications folder and open it. On Linux, unpack it
            and run <code>MuchQ-Studio</code>.
          </p>
          <p>On Linux, either way, it needs what the other apps do, and Zenity or KDialog to open and save songs.</p>
          <p>
            To remove it, close it, then use MuchQ Installer or <code>muchq-plugins remove studio</code>. If you unpacked it
            yourself, delete it. Your songs and settings stay.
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
            Name the plug-in, then rescan in your DAW. Your presets stay.
          </p>
          <pre>
            <code>muchq-plugins remove moono</code>
          </pre>
          <p>
            If you installed without internet, run <code>python3 muchq-plugins remove moono</code> in the folder you
            unpacked.
          </p>
          <p>
            If you unpacked the plug-in yourself, delete it from <code>~/.vst3</code> instead.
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
