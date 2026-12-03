import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ChatMessage } from '@/types/roomChat'
import { mergeChatMessages } from '@/types/roomChat'
import { HUB_RESUME_TOKEN_KEY } from '@/utils/hubSession'
import { nameIn, storeDisplayName, storedDisplayName } from '@/utils/displayName'
import { HUB_GAMES, HubStream, hubPlayUrl, isHubGame } from '@/utils/hubStream'
import type { HubGameName, HubRoom, HubSessionReady } from '@/utils/hubStream'
import { HubWorldLink } from '@/utils/hubWorldLink'
import { PLANE_GEOMETRY } from '@/utils/surface'
import { VoiceMesh } from '@/utils/voiceMesh'
import type { VoiceDevice } from '@/utils/voiceMesh'
import { browserVoiceDevice } from '@/utils/voiceDevice'
import { GAME_TABLES } from '@/apps/lobby/games'
import type { JoinedUpdate, LobbyTables, TableHook, TableHookProps } from '@/apps/lobby/games'
import { QUICK_ROOM_ID } from '@/apps/wordchains/wire'
import type { WordchainLetters } from '@/apps/wordchains/wire'

// The lobby (MoonBase#1490): the one page for the games hub. One stream
// carries the room, its chat, the world, and the tables. The world is
// always up — the hub puts this session in its room's world, or the
// plaza's — and a table of any game swaps the main view while the
// world keeps ticking (MoonBase#1502). A seat is at one table at most,
// so at most one of the table hooks holds a view.
//
// The world follows the hub's room. The hub leaves a world for this
// session on every room change and at every close, and refuses a second
// join to one it already stands in — so the join goes out once per room
// the session settles in, and a roomState that only re-projects the same
// room is not a change.
//
// Voice is the room's too: leaving the room, a dropped socket and a new
// session each take this session out of it at the hub, and here.

// The quick race's pool has no code to share: its URL, and its tables
// are the shortcut's own, which resumes the seat on a reload.
const QUICK_RACE_PATH = '/games?play=wordchain'
export const lobbyRoomPath = (roomId: string) =>
  roomId === QUICK_ROOM_ID ? QUICK_RACE_PATH : `/games/room/${encodeURIComponent(roomId)}`
export const lobbyTablePath = (roomId: string, gameId: string) =>
  roomId === QUICK_ROOM_ID ? QUICK_RACE_PATH : `${lobbyRoomPath(roomId)}/table/${encodeURIComponent(gameId)}`

const NOTICE_MS = 3000

// The room's chat; it is open the whole time the session is in a room.
// A fresh room has no history to replay, so the wire says nothing
// until someone speaks.
export interface LobbyChat {
  messages: ChatMessage[]
  replayUpTo: number
  rejection: { seq: number; reason: string } | null
}

export interface UseLobbyProps {
  // Open a chess table once admitted, preserving any existing seat.
  quickChess?: boolean
  // Seek a quick word chains race once admitted to no room (MoonBase#1736).
  quickWordchain?: boolean
  // The share link's room, joined once the session is ready, and the
  // table in it to sit at once the room is in hand.
  permalinkRoomId?: string | null
  permalinkGameId?: string | null
  onConnectionChange?: (connected: boolean) => void
  onPlayerIdChange?: (id: string | null) => void
  // The microphone, peer connections and playback; the browser's unless
  // a test stands in.
  voiceDevice?: VoiceDevice
}

export interface UseLobby extends LobbyTables {
  playerId: string
  connected: boolean
  lost: string | null
  // Another window took this player's seat; this one waits to be asked.
  superseded: boolean
  // Dials again with the same identity: after a supersede, or once the
  // stream has given up.
  playHere: () => void
  // A link to another room, held back because this session is seated at
  // a table in this one: follow it (the table is given up) or stay.
  roomLink: RoomLink | null
  followRoomLink: () => void
  stayInRoom: () => void
  room: HubRoom | null
  chat: LobbyChat
  notice: string
  roomCode: string
  setRoomCode: (code: string) => void
  createRoom: () => void
  joinRoom: () => void
  leaveRoom: () => void
  // A quick word chains race, from the plaza (MoonBase#1736).
  quickRace: (letters?: WordchainLetters) => void
  sendChat: (text: string) => void
  // The name this device shows beside its id (MoonBase#1519): kept here,
  // sent to the hub on every session; empty for none.
  displayName: string
  setDisplayName: (name: string) => void
  // A player as people read them: the name the room lists, else the id.
  nameOf: (playerId: string) => string
  world: HubWorldLink
  voice: VoiceMesh
}

// A share link's room, and the table it named.
export interface RoomLink {
  roomId: string
  gameId: string | null
}

// A share link's room the session is on its way to: leaving the resumed
// one (unless seated at a table there), or asked for this one, and
// waiting on the hub.
interface RoomSwitch extends RoomLink {
  // The leave is sent; until then the resumed room's state decides.
  leaving: boolean
}

// The room without tables of games this page predates: a hub deployed
// ahead of the site hosts games the lobby cannot draw or join.
const knownGames = (room: HubRoom): HubRoom => ({
  ...room,
  games: room.games.filter(table => isHubGame(table.game ?? 'golf'))
})

export const useLobby = ({
  quickChess = false,
  quickWordchain = false,
  permalinkRoomId = null,
  permalinkGameId = null,
  onConnectionChange,
  onPlayerIdChange,
  voiceDevice = browserVoiceDevice
}: UseLobbyProps = {}): UseLobby => {
  const [playerId, setPlayerId] = useState('')
  const [connected, setConnected] = useState(false)
  const [lost, setLost] = useState<string | null>(null)
  const [superseded, setSuperseded] = useState(false)
  const [roomLink, setRoomLink] = useState<RoomLink | null>(null)
  const [room, setRoom] = useState<HubRoom | null>(null)
  const [notice, setNotice] = useState('')
  const [roomCode, setRoomCode] = useState('')
  const [chat, setChat] = useState<LobbyChat>({ messages: [], replayUpTo: 0, rejection: null })

  const streamRef = useRef<HubStream | null>(null)
  const [displayName, setDisplayNameState] = useState(storedDisplayName)
  const displayNameRef = useRef(displayName)
  // Capture the entry intent before room navigation replaces the query string.
  const quickChessPending = useRef(quickChess && !permalinkRoomId)
  const quickChessRoomAsked = useRef(false)
  const quickWordchainPending = useRef(quickWordchain && !permalinkRoomId)
  const noticeTimeoutRef = useRef<number | null>(null)
  // The stream's callbacks are created once; anything they consult
  // rides a ref so the closure never goes stale.
  // The room the hub has this session in; null is the plaza.
  const roomIdRef = useRef<string | null>(null)
  // The room whose world this session joined; undefined is no world.
  const worldRoomRef = useRef<string | null | undefined>(undefined)
  const permalinkRef = useRef({ roomId: permalinkRoomId, gameId: permalinkGameId })
  const switchRef = useRef<RoomSwitch | null>(null)
  // The table the share link named, sat at once its room arrives.
  const tablePendingRef = useRef<string | null>(null)
  const chatSeqRef = useRef(0)
  const navigate = useNavigate()

  useEffect(() => {
    permalinkRef.current = { roomId: permalinkRoomId, gameId: permalinkGameId }
  }, [permalinkRoomId, permalinkGameId])

  const showNotice = useCallback((message: string) => {
    setNotice(message)
    if (noticeTimeoutRef.current) clearTimeout(noticeTimeoutRef.current)
    noticeTimeoutRef.current = window.setTimeout(() => {
      setNotice('')
      noticeTimeoutRef.current = null
    }, NOTICE_MS)
  }, [])

  const resetChat = useCallback(() => {
    setChat({ messages: [], replayUpTo: 0, rejection: null })
  }, [])

  // One link for the life of the hook; the renderer attaches to it when
  // its canvas mounts.
  const worldRef = useRef<HubWorldLink | null>(null)
  if (worldRef.current === null) {
    worldRef.current = new HubWorldLink(
      () => streamRef.current,
      () => {
        streamRef.current?.disconnect()
        streamRef.current?.connect()
      }
    )
  }
  const world = worldRef.current
  const voiceRef = useRef<VoiceMesh | null>(null)
  if (voiceRef.current === null) {
    voiceRef.current = new VoiceMesh((action, payload) => streamRef.current?.voice(action, payload), voiceDevice)
  }
  const voice = voiceRef.current

  const enterWorld = useCallback(
    (roomId: string | null) => {
      if (worldRoomRef.current === roomId) return
      // The plaza is flat, whatever shape the room being left was: the
      // spawn has to be a point of the world being joined.
      if (roomId === null) world.roomGeometry(PLANE_GEOMETRY)
      worldRoomRef.current = roomId
      world.join()
    },
    [world]
  )
  const dropWorld = useCallback(() => {
    worldRoomRef.current = undefined
    world.dropped()
  }, [world])

  // One move per game, each in its own envelope.
  const moves = useMemo(
    () =>
      Object.fromEntries(
        HUB_GAMES.map(game => [game, (name: string, payload: unknown = {}) => streamRef.current?.move(game, name, payload)])
      ) as Record<HubGameName, TableHookProps['move']>,
    []
  )
  const onTableLeft = useCallback(() => {
    setRoomLink(null)
    // On the way to another room, the URL already names it.
    if (switchRef.current !== null) return
    // The pool has nothing to stay for once its table is gone.
    if (roomIdRef.current === QUICK_ROOM_ID) {
      streamRef.current?.leaveRoom()
      return
    }
    if (roomIdRef.current !== null) navigate(lobbyRoomPath(roomIdRef.current), { replace: true })
  }, [navigate])
  const inQuickRace = useCallback(() => roomIdRef.current === QUICK_ROOM_ID, [])
  const tables = {} as Record<HubGameName, TableHook>
  for (const game of HUB_GAMES) {
    // HUB_GAMES is a module constant: the same hooks, in the same order,
    // every render.
    tables[game] = GAME_TABLES[game].useTable({ playerId, move: moves[game], showNotice, onLeft: onTableLeft, inQuickRace })
  }
  const tablesRef = useRef(tables)
  tablesRef.current = tables
  const clearTables = useCallback(() => {
    for (const game of HUB_GAMES) tablesRef.current[game].clear()
  }, [])

  // The share link's table, once its room is in hand: a table still
  // waiting is joined here; anything else is reported, and the room
  // stays.
  const sitAtPendingTable = useCallback(
    (next: HubRoom) => {
      const gameId = tablePendingRef.current
      if (gameId === null) return
      tablePendingRef.current = null
      // A seat the hub still holds at a table comes back on its own, as
      // the gameJoined that follows this roomState.
      const me = next.players.find(player => player.playerId === streamRef.current?.playerId)
      if (me?.table !== undefined) return
      const table = next.games.find(summary => summary.gameId === gameId)
      if (table === undefined) {
        showNotice(`Table ${gameId} is gone`)
        return
      }
      // A summary from before the game was named is golf's.
      const game: string = table.game ?? 'golf'
      if (!isHubGame(game)) {
        showNotice(`Table ${gameId} is a game this page does not know yet: reload to play it`)
        return
      }
      if (table.status !== 'waiting') {
        showNotice(`Table ${gameId} is in play`)
        return
      }
      tablesRef.current[game].joinTable(gameId)
    },
    [showNotice]
  )

  const handleSessionReady = useCallback(
    (ready: HubSessionReady) => {
      setPlayerId(ready.playerId)
      onPlayerIdChange?.(ready.playerId)
      // The hub keeps a name per session: a new one hears it again.
      if (displayNameRef.current !== '') streamRef.current?.setName(displayNameRef.current)
      // A seat that survived the disconnect comes back as a gameJoined
      // after this; one that did not sends nothing, and the old table
      // must not linger.
      clearTables()
      world.sessionReady(ready.playerId)
      voice.dropped()
      voice.sessionReady(ready.playerId)
      // A fresh seat, or one whose close left the world: in none yet.
      worldRoomRef.current = undefined
      switchRef.current = null
      tablePendingRef.current = null
      setRoomLink(null)
      const here = ready.roomId ?? null
      // A reconnect that lands somewhere other than the room this
      // session was showing — the room reaped while it was away, or a
      // fresh seat — leaves nothing of that room behind: a panel still
      // showing it offers tables the hub refuses as "not in a room".
      if (here !== roomIdRef.current) {
        setRoom(null)
        resetChat()
      }
      roomIdRef.current = here
      const wanted = permalinkRef.current
      if (wanted.roomId && wanted.roomId !== here) {
        // The link names another room: join it outright when there is no
        // resumed room; otherwise the resumed room's state decides whether
        // to leave it (handleRoom), then join on the roomLeft. The world
        // waits for the room to settle.
        switchRef.current = { roomId: wanted.roomId, gameId: wanted.gameId ?? null, leaving: false }
        if (here === null) streamRef.current?.joinRoom(wanted.roomId)
        return
      }
      if (wanted.gameId) tablePendingRef.current = wanted.gameId
      if (here !== null && !wanted.roomId) navigate(lobbyRoomPath(here), { replace: true })
      // A resumed room's world waits for its roomState, which names the
      // surface; handleRoom enters it once that has landed.
      if (here === null) enterWorld(null)
      // The shortcut's one chance: from no room, a seek; resumed anywhere,
      // the seat already says where the session is.
      if (here === null && quickWordchainPending.current) {
        const { wordchain } = tablesRef.current as LobbyTables
        wordchain.seek()
      }
      quickWordchainPending.current = false
      if (here === null && quickChessPending.current && !quickChessRoomAsked.current) {
        quickChessRoomAsked.current = true
        streamRef.current?.createRoom()
      }
    },
    [clearTables, enterWorld, navigate, onPlayerIdChange, resetChat, voice, world]
  )

  const handleRoom = useCallback(
    (next: HubRoom) => {
      // The room's surface, before its world is joined: the spawn has to
      // be a point of it or the hub refuses the join (MoonBase#1554).
      worldRef.current?.roomGeometry(next.geometry ?? PLANE_GEOMETRY)
      let pending = switchRef.current
      if (pending !== null && !pending.leaving && next.roomId !== pending.roomId) {
        // A link opened mid-game (often in a new tab, the same player) must
        // not cost the seat unasked: seated at a table here, the session
        // stays and offers the link.
        const me = next.players.find(player => player.playerId === streamRef.current?.playerId)
        if (me?.table !== undefined) {
          setRoomLink({ roomId: pending.roomId, gameId: pending.gameId })
          switchRef.current = null
          pending = null
          navigate(lobbyRoomPath(next.roomId), { replace: true })
        } else {
          pending.leaving = true
          streamRef.current?.leaveRoom()
        }
      }
      if (pending !== null && next.roomId !== pending.roomId) {
        // The resumed room's own state, on the way out of it.
        roomIdRef.current = next.roomId
        setRoom(knownGames(next))
        return
      }
      const changed = roomIdRef.current !== next.roomId
      roomIdRef.current = next.roomId
      if (pending !== null) {
        switchRef.current = null
        tablePendingRef.current = pending.gameId
      }
      if (changed) {
        resetChat()
        navigate(lobbyRoomPath(next.roomId), { replace: true })
      }
      setRoom(knownGames(next))
      enterWorld(next.roomId)
      sitAtPendingTable(next)
      if (quickChessPending.current) {
        quickChessPending.current = false
        const me = next.players.find(player => player.playerId === streamRef.current?.playerId)
        if (me?.table === undefined) tablesRef.current.chess.createTable()
      }
    },
    [enterWorld, navigate, resetChat, sitAtPendingTable]
  )

  const handleRoomLeft = useCallback((roomId: string) => {
    // The hub acknowledges every leaveRoom (MoonBase#1802). One naming no
    // room, for a page already outside one, is a repeated leave: mid-switch,
    // acting on it would join the linked room twice.
    if (roomId === '' && roomIdRef.current === null) return
    setRoomLink(null)
    roomIdRef.current = null
    setRoom(null)
    clearTables()
    voice.dropped()
    resetChat()
    const pending = switchRef.current
    if (pending !== null) {
      streamRef.current?.joinRoom(pending.roomId)
      return
    }
    navigate('/games', { replace: true })
    enterWorld(null)
  }, [clearTables, enterWorld, navigate, resetChat, voice])

  const handleRejected = useCallback(
    (reason: string) => {
      quickChessPending.current = false
      quickWordchainPending.current = false
      // Whatever was refused, nothing a table asked for arrived.
      for (const game of HUB_GAMES) tablesRef.current[game].handleRejected?.()
      voice.rejected(reason)
      chatSeqRef.current += 1
      setChat(prev => ({ ...prev, rejection: { seq: chatSeqRef.current, reason } }))
      const pending = switchRef.current
      // Until the hub's roomLeft the link's join is unsent, so a refusal
      // on the way out is something else's: a move the table had queued.
      if (pending === null || (pending.leaving && roomIdRef.current !== null)) {
        showNotice(reason)
        return
      }
      // The switch failed; the hub has this session where it is. The
      // hub's reason covers a seat still in a room, which this one is
      // not: the link's room is what is missing.
      switchRef.current = null
      const here = roomIdRef.current
      navigate(here === null ? '/games' : lobbyRoomPath(here), { replace: true })
      enterWorld(here)
      showNotice(`Room ${pending.roomId} is gone`)
    },
    [enterWorld, navigate, showNotice, voice]
  )

  // Each game's envelope to its table; a gameJoined — sat at from here,
  // or the seat a resume found still held — names the table in the URL.
  const handleGame = useCallback(
    (game: HubGameName, update: Record<string, unknown>) => {
      ;(tablesRef.current[game].handleUpdate as (update: Record<string, unknown>) => void)(update)
      // games.tsx refuses a game whose update type lacks this.
      const joined = (update as JoinedUpdate).gameJoined?.view.gameId
      if (joined !== undefined && roomIdRef.current !== null) {
        navigate(lobbyTablePath(roomIdRef.current, joined), { replace: true })
      }
    },
    [navigate]
  )

  useEffect(() => {
    const stream = new HubStream({
      playUrl: hubPlayUrl(),
      resumeTokenKey: HUB_RESUME_TOKEN_KEY,
      callbacks: {
        onConnection: up => {
          setConnected(up)
          if (up) {
            setLost(null)
            setSuperseded(false)
          } else {
            dropWorld()
            voice.dropped()
          }
          onConnectionChange?.(up)
        },
        onSessionReady: handleSessionReady,
        onRoom: handleRoom,
        onRoomLeft: handleRoomLeft,
        onChat: message =>
          setChat(prev => ({ ...prev, messages: mergeChatMessages(prev.messages, [message]) })),
        onChatHistory: messages =>
          setChat(prev => ({
            ...prev,
            messages: mergeChatMessages(prev.messages, messages),
            replayUpTo: Math.max(prev.replayUpTo, ...messages.map(m => m.messageId))
          })),
        onRejected: handleRejected,
        onGame: handleGame,
        onLobby: update => world.apply(update),
        onVoice: update => voice.apply(update),
        onSuperseded: () => {
          setLost(null)
          setSuperseded(true)
        },
        onLost: reason => {
          setSuperseded(false)
          dropWorld()
          voice.dropped()
          setLost(reason)
        }
      }
    })
    streamRef.current = stream
    stream.connect()
    return () => {
      stream.disconnect()
      streamRef.current = null
      voice.dropped()
      if (noticeTimeoutRef.current) clearTimeout(noticeTimeoutRef.current)
    }
    // The stream lives as long as the app; its callbacks read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const createRoom = useCallback(() => streamRef.current?.createRoom(), [])
  const joinRoom = useCallback(() => {
    // Codes are minted upper-case and looked up exactly.
    const code = roomCode.trim().toUpperCase()
    if (!code) {
      showNotice('Enter a room code')
      return
    }
    streamRef.current?.joinRoom(code)
  }, [roomCode, showNotice])
  const leaveRoom = useCallback(() => streamRef.current?.leaveRoom(), [])
  const quickRace = useCallback((letters?: WordchainLetters) => (tablesRef.current as LobbyTables).wordchain.seek(letters), [])
  const sendChat = useCallback((text: string) => streamRef.current?.chat(text), [])
  const setDisplayName = useCallback((typed: string) => {
    const name = typed.trim()
    displayNameRef.current = name
    setDisplayNameState(name)
    storeDisplayName(name)
    streamRef.current?.setName(name)
  }, [])
  const nameOf = useCallback((id: string) => nameIn(room, id), [room])
  // Takes the seat back from the other window, which is told in turn.
  const playHere = useCallback(() => {
    setSuperseded(false)
    streamRef.current?.connect()
  }, [])

  // Gives up the table and the room for the link's: the hub's leave
  // takes the seat with it, and the roomLeft joins the linked room.
  const followRoomLink = useCallback(() => {
    // Once: a second click before the render would send a second leave.
    if (roomLink === null || switchRef.current !== null) return
    setRoomLink(null)
    switchRef.current = { roomId: roomLink.roomId, gameId: roomLink.gameId, leaving: true }
    navigate(
      roomLink.gameId === null ? lobbyRoomPath(roomLink.roomId) : lobbyTablePath(roomLink.roomId, roomLink.gameId),
      { replace: true }
    )
    streamRef.current?.leaveRoom()
  }, [navigate, roomLink])
  const stayInRoom = useCallback(() => setRoomLink(null), [])

  return {
    playerId,
    connected,
    lost,
    superseded,
    playHere,
    roomLink,
    followRoomLink,
    stayInRoom,
    room,
    chat,
    notice,
    roomCode,
    setRoomCode,
    createRoom,
    joinRoom,
    leaveRoom,
    quickRace,
    sendChat,
    displayName,
    setDisplayName,
    nameOf,
    world,
    voice,
    ...(tables as LobbyTables)
  }
}
