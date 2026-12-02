import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import ThoughtsGame from '@/apps/thoughts/components/ThoughtsGame'
import GameReview from '@/apps/chess/components/GameReview'
import RoomChat, { type RoomChatHandle } from './RoomChat'
import CommandMenu, { type CommandMenuHandle } from './CommandMenu'
import { lobbyCommands } from '../lobbyCommands'
import { CommandRegistry } from '@/utils/commandRegistry'
import { lobbyTablePath, useLobby } from '@/hooks/useLobby'
import type { RoomLink, UseLobby, UseLobbyProps } from '@/hooks/useLobby'
import LobbyPanel from './LobbyPanel'
import ChallengeDiscovery from './ChallengeDiscovery'
import { GAME_TABLES } from '../games'
import type { GameTable, LobbyTables, TableContext } from '../games'
import type { HubGameName } from '@/utils/hubStream'
import { HUB_GAMES } from '@/utils/hubStream'
import { safeLocalStorage } from '@/utils/safeLocalStorage'
import { displayNameCommand } from '@/utils/displayName'
import { SLASH_COMMANDS } from '@/types/roomChat'
import { QUICK_ROOM_ID } from '@/apps/wordchains/wire'
import styles from './LobbyGame.module.css'

// The lobby: the world as the main view, the panel beside it, the room's
// chat, and — while this session sits at a table of any game — the
// table over the world, which keeps ticking underneath so presence and
// chat never drop. The panel hides behind a toggle while a table is up.
// Over all of it, the command menu: the world and the lobby both publish
// into one registry, and Escape opens it.

// Hiding the panel is how the bare world is asked for, so that choice
// outlives the visit; showing it again forgets it. Otherwise the panel
// opens where there is room for it beside the world.
const PANEL_KEY = 'lobby.panel'

// The games whose tables can take the screen, and while: chess while a
// game is played, word chains while a race runs.
const FOCUS_WHILE: { [G in 'chess' | 'wordchain']: NonNullable<LobbyTables[G]['view']>['phase'] } = {
  chess: 'playing', wordchain: 'racing'
}
const focusableView = (game: HubGameName, tables: LobbyTables) => {
  if (game !== 'chess' && game !== 'wordchain') return null
  const view = tables[game].view
  return view?.phase === FOCUS_WHILE[game] ? view : null
}

const panelWanted = (): boolean => safeLocalStorage.get(PANEL_KEY) !== 'hidden' && window.innerWidth > 700

const LobbyGame = (props: UseLobbyProps) => {
  const lobby = useLobby(props)
  const [challenge, setChallenge] = useState<string | null>(null)
  const { chess, chat, connected, playerId, notice, room, setDisplayName } = lobby
  const [challengeRoom, setChallengeRoom] = useState(room?.roomId)
  if (challengeRoom !== room?.roomId) {
    setChallengeRoom(room?.roomId)
    setChallenge(null)
  }
  const { history: chessHistory, loadHistory: loadChessHistory } = chess
  const { history: goHistory, loadHistory: loadGoHistory } = lobby.go
  // A chess review (MoonBase#1637) takes the screen as a table does.
  const atTable = HUB_GAMES.some(game => lobby[game].view !== null) || chess.review !== null
  // Focus is for play: body scroll locks and the table takes the screen.
  // The ending's chrome needs that space, and keeping the lock while
  // autofocus lands on Next game has left iOS Safari's visual viewport
  // stuck zoomed on phones. In play is part of focusedGame itself so the
  // first ended render drops the overlay — clearing focus alone would still
  // paint one focus+ended frame. Each new race deliberately asks for
  // focus again, leaving its result and next-race controls room between races.
  const [focus, setFocus] = useState<{ game: HubGameName; gameId: string } | null>(null)
  const focusedGame = ((): HubGameName | null => {
    if (focus === null || chess.review !== null) return null
    const view = focusableView(focus.game, lobby)
    if (view === null || view.gameId !== focus.gameId) return null
    return focus.game
  })()
  if (focus !== null && focusedGame === null) setFocus(null)
  const focused = focusedGame !== null
  useEffect(() => {
    if (!focused) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // The topmost dialog owns Escape; the table stays focused beneath it.
      if (document.querySelector('[role="dialog"]')) return
      event.preventDefault()
      event.stopImmediatePropagation()
      setFocus(null)
    }
    window.addEventListener('keydown', escape, true)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', escape, true)
    }
  }, [focused])
  const tableContext: TableContext = {
    playerId,
    connected,
    // A rummy dealer among these lets any seat deal (MoonBase#1609).
    away: (room?.players ?? []).filter(player => !player.connected).map(player => player.playerId),
    tableUrl: gameId => (room === null ? null : `${window.location.origin}${lobbyTablePath(room.roomId, gameId)}`)
  }
  // A table takes the screen, so the panel folds away when one comes up
  // and returns to what the player wants when it goes.
  const [panelOpen, setPanelOpen] = useState(panelWanted)
  const [foldedFor, setFoldedFor] = useState(atTable)
  if (foldedFor !== atTable) {
    setFoldedFor(atTable)
    setPanelOpen(!atTable && panelWanted())
  }
  // Over a table the toggle is about room on screen, not the world, so
  // only a choice made away from one is kept.
  const togglePanel = () => {
    if (!atTable) {
      if (panelOpen) safeLocalStorage.set(PANEL_KEY, 'hidden')
      else safeLocalStorage.remove(PANEL_KEY)
    }
    setPanelOpen(!panelOpen)
  }
  // The table takes its own focus on mount; when it goes, the button the
  // player last used is gone with it, so focus lands on the toggle.
  const toggleRef = useRef<HTMLButtonElement>(null)
  const roomCodeRef = useRef<HTMLInputElement>(null)
  const chatRef = useRef<RoomChatHandle>(null)
  const menuRef = useRef<CommandMenuHandle>(null)
  // Stable, so the world's tap binding (and a run of taps) survives renders.
  const openMenu = useCallback(() => menuRef.current?.open(), [])
  const [commands] = useState(() => new CommandRegistry())
  // Asked for by the menu: the panel comes up, then the field is focused.
  const [roomCodeAsked, setRoomCodeAsked] = useState(0)
  // The menu's own word in the status line, until the hook has one or a
  // couple of seconds pass.
  const [said, setSaid] = useState('')
  // Chat shows nothing for /name, so the status line confirms it.
  const chatCommands = useMemo(
    () => [
      ...SLASH_COMMANDS,
      displayNameCommand(name => {
        setDisplayName(name)
        setSaid(`Name set to ${name}`)
      })
    ],
    [setDisplayName]
  )
  useEffect(() => {
    if (!said) return
    const timer = window.setTimeout(() => setSaid(''), 2000)
    return () => window.clearTimeout(timer)
  }, [said])
  useEffect(() => {
    if (roomCodeAsked > 0) roomCodeRef.current?.focus()
  }, [roomCodeAsked])

  const wasAtTable = useRef(atTable)
  useEffect(() => {
    if (wasAtTable.current && !atTable) toggleRef.current?.focus()
    wasAtTable.current = atTable
  }, [atTable])

  // The voice entries follow the mesh, which changes off React's clock.
  useSyncExternalStore(lobby.voice.subscribe, lobby.voice.view)
  const offered = lobbyCommands(lobby, {
    panelOpen,
    togglePanel,
    askRoomCode: () => {
      setPanelOpen(true)
      setRoomCodeAsked(asked => asked + 1)
    },
    openChat: () => chatRef.current?.open(),
    askBot: () => chatRef.current?.askBot(),
    say: setSaid,
  })
  useEffect(() => commands.publish('lobby', offered))
  useEffect(() => () => commands.withdraw('lobby'), [commands])

  // Chess history is asked for on room arrival — not when the panel's
  // Chess games section mounts — so a room that isn't published yet is
  // published even while the lobby stays folded (narrow screens, the
  // remembered hide, a table opened from the command menu).
  useEffect(() => {
    if (room === null || !connected || chessHistory !== null) return
    loadChessHistory()
  }, [room, connected, chessHistory, loadChessHistory])
  // Go's too: its section shows only once the room has played go. A
  // game's end shows in the room's go tables, which every member hears,
  // seated or not, so each change to them asks again.
  useEffect(() => {
    if (room === null || !connected || goHistory !== null) return
    loadGoHistory()
  }, [room, connected, goHistory, loadGoHistory])
  const goTables =
    room?.games
      .filter(game => game.game === 'go')
      .map(game => `${game.gameId}:${game.status}`)
      .sort()
      .join(' ') ?? ''
  const heardGoTables = useRef(goTables)
  useEffect(() => {
    if (heardGoTables.current === goTables) return
    heardGoTables.current = goTables
    if (connected && goHistory !== null) loadGoHistory()
  }, [goTables, connected, goHistory, loadGoHistory])

  return (
    <>
      <ThoughtsGame link={lobby.world} commands={commands} onTripleTap={openMenu} />
      <ChallengeDiscovery key={room?.roomId ?? 'plaza'} lobby={lobby} selected={challenge} onSelect={setChallenge} />
      {HUB_GAMES.map(game => {
        const focusView = focusableView(game, lobby)
        return lobby[game].view !== null && (
          <div key={game} className={`${styles.tableOverlay} ${focusedGame === game ? styles.focusOverlay : ''}`} data-table-focus={focusedGame === game ? game : undefined}>
            {focusView !== null && (
              <button
                type="button"
                className={styles.focusToggle}
                aria-pressed={focusedGame === game}
                onClick={() =>
                  setFocus(focusedGame === game ? null : { game, gameId: focusView.gameId })
                }
              >
                {focusedGame === game ? 'Exit focus' : 'Focus game'}
              </button>
            )}
            <GameTableView game={game} tables={lobby} context={tableContext} />
          </div>
        )
      })}
      {/* A finished game under review, over any table: closing it goes
          back to whatever was under it. */}
      {chess.review !== null && (
        <div className={`${styles.tableOverlay} ${styles.reviewOverlay}`}>
          <GameReview review={chess.review} playerId={playerId} onClose={chess.closeReview} />
        </div>
      )}
      <button
        hidden={focused}
        ref={toggleRef}
        type="button"
        className={styles.panelToggle}
        onClick={togglePanel}
        aria-expanded={panelOpen}
        aria-controls="lobby-panel"
      >
        {panelOpen ? 'Hide lobby' : 'Lobby'}
      </button>
      {panelOpen && !focused && (
        <div id="lobby-panel">
          <LobbyPanel onPreviewChallenge={setChallenge} lobby={lobby} roomCodeRef={roomCodeRef} onOpenChat={() => chatRef.current?.open()} />
        </div>
      )}
      {/* The quick race's pool has no chat: the hub refuses it. */}
      {room !== null && room.roomId !== QUICK_ROOM_ID && (
        <div className={styles.chatHost} hidden={focused} inert={focused}>
          <RoomChat
            ref={chatRef}
            messages={chat.messages}
            playerId={playerId}
            connected={connected}
            replayUpTo={chat.replayUpTo}
            rejection={chat.rejection}
            onSend={lobby.sendChat}
            nameOf={lobby.nameOf}
            slashCommands={chatCommands}
          />
        </div>
      )}
      {lobby.lost && (
        <div className={styles.hubLost} role="status">
          {lobby.lost}{' '}
          <button type="button" onClick={lobby.playHere}>
            Reconnect
          </button>
        </div>
      )}
      {lobby.superseded && (
        <div className={styles.hubLost} role="status">
          Playing in another window{' '}
          <button type="button" onClick={lobby.playHere}>
            Play here
          </button>
        </div>
      )}
      {lobby.roomLink && connected && <RoomLinkBanner link={lobby.roomLink} lobby={lobby} />}
      <CommandMenu registry={commands} ref={menuRef} />
      <div className={`${styles.notice} ${notice || said ? '' : styles.noticeEmpty}`} role="status">
        {notice || said}
      </div>
    </>
  )
}

export default LobbyGame

// A link to another room, held back while seated here. Leaving a game in
// play forfeits it, so that asks first, as Resign does.
function RoomLinkBanner({ link, lobby }: { link: RoomLink; lobby: UseLobby }) {
  const [confirming, setConfirming] = useState(false)
  // The confirm takes Go's place, and its focus.
  const confirmRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (confirming) confirmRef.current?.focus()
  }, [confirming])
  const { room, playerId } = lobby
  const table = room?.players.find(player => player.playerId === playerId)?.table
  const status = room?.games.find(game => game.gameId === table?.gameId)?.status
  const inPlay = status !== undefined && status !== 'waiting'
  return (
    <div className={styles.hubLost} role="status">
      {inPlay ? 'You are in a game' : 'You are at a table'} in room {room?.roomId}.{' '}
      {confirming ? (
        <button type="button" ref={confirmRef} onClick={lobby.followRoomLink}>
          Forfeit and go to room {link.roomId}
        </button>
      ) : (
        <button type="button" onClick={inPlay ? () => setConfirming(true) : lobby.followRoomLink}>
          Go to room {link.roomId}
        </button>
      )}{' '}
      <button type="button" onClick={lobby.stayInRoom}>
        Stay
      </button>
    </div>
  )
}

// One game's table, if its hook holds a view. The registry pairs each
// hook with its own table; TypeScript cannot follow that pairing through
// an index, hence the one cast.
function GameTableView<G extends HubGameName>({ game, tables, context }: { game: G; tables: LobbyTables; context: TableContext }) {
  const table = tables[game]
  const Table = GAME_TABLES[game].Table as GameTable<LobbyTables[G]>['Table']
  return <Table table={table} context={context} />
}
