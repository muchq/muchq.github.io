// The games hub's one stream, game-agnostic: the session mint, the
// smithy event-stream socket with its reconnect loop, the room and chat
// commands and events, the lobby envelope (the world), the voice
// envelope (the room's voice), and one envelope per game (HUB_GAMES)
// whose contents are the game client's business.
//
// Wire shape (smithy-cpp ADR-0018 JSON-text mode):
//   - POST /games/v2/session {resumeToken?} -> {playerId, ticket, resumeToken}
//   - new WebSocket(playUrl + "?ticket=...", "smithy.eventstream.v1+json")
//   - frames both ways: {"event": "<member>", "payload": {...}}
//   - room commands are bare: {"event":"joinRoom","payload":{"roomId":"..."}}
//   - game moves ride their envelope: {"event":"castle","payload":{"move":{"ready":{}}}}
//   - game updates arrive the same way: {"event":"castle","payload":{"update":{...}}}
//   - the world rides the lobby envelope: {"event":"lobby","payload":{"action":{"move":{...}}}}
//     up, {"event":"lobby","payload":{"update":{"playerMoved":{...}}}} down
//   - a room's voice rides its own envelope the same way, action up and
//     update down: {"event":"voice","payload":{"action":{"join":{}}}}
//   - room chat: ChatMessage {messageId, playerId, text, sentAtUnixMillis,
//     bot?, wordchain?}. `bot: true` marks a bot's reply, whose playerId
//     names it (`microgpt`, `mithril`); `wordchain` is mithril's ladder.
//     Ordinary messages omit both (games.smithy).
//   - a refusal that ends the stream: {"exception":"<shape>","payload":{"message":"..."}}
//

import type { ChatMessage } from '@/types/roomChat'
import type { GameStatePlayer } from '@/types/game'
import type { TapeSplat } from './tapeSplats'
import type { Geometry } from './surface'
import { safeLocalStorage } from './safeLocalStorage'
import type { VoiceAction, VoiceUpdate } from './voiceMesh'
import { HUB_SUBPROTOCOL, hubPlayUrl, mintHubSession } from './hubSession'

export { hubPlayUrl }

// 2s x 10 sits well inside the hub's 5-minute reconnect grace.
const RECONNECT_DELAY_MS = 2000
const MAX_RECONNECT_ATTEMPTS = 10
// How the hub closes a wire whose seat a newer connection took
// (MoonBase games_hub README).
const SUPERSEDED_CLOSE_CODE = 4001

// --- wire shapes (mirrors model/games.smithy; each game envelope stays opaque) ---

// Every game the hub hosts, each in its own envelope.
export const HUB_GAMES = ['golf', 'castle', 'rummy', 'chess', 'pong', 'spades', 'go', 'wordchain'] as const
export type HubGameName = (typeof HUB_GAMES)[number]

export function isHubGame(event: string): event is HubGameName {
  return (HUB_GAMES as readonly string[]).includes(event)
}

// The table a member is at, pending or in play (MoonBase#1490); absent
// while idle, which is how the lobby tells who is free.
export interface HubTable {
  game: HubGameName
  gameId: string
}

export interface HubRoomPlayer {
  playerId: string
  // The name the player chose; absent until they choose one.
  name?: string
  connected: boolean
  gamesPlayed: number
  gamesWon: number
  totalScore: number
  table?: HubTable
}

// The world's updates, one key each, as the lobby envelope carries them
// (thoughts.smithy's LobbyUpdate).
// `tape` is what is already on the glasshouse's glass, oldest first and
// at most 32 (MoonBase#1563): absent off a glasshouse, and until deja's
// first event lands. A live event arrives on its own as `tape`.
export type LobbyUpdate =
  | { worldState: { players: GameStatePlayer[]; geometry?: Geometry; tape?: TapeSplat[] } }
  | { geometryChanged: { geometry: Geometry; players: GameStatePlayer[]; tape?: TapeSplat[] } }
  | { playerJoined: { player: GameStatePlayer } }
  | { playerMoved: { playerId: string; position: [number, number, number] } }
  | { shapeChanged: { playerId: string; shape: number } }
  | { playerLeft: { playerId: string } }
  | { tape: TapeSplat }

export type LobbyActionName = 'join' | 'move' | 'shape' | 'leave' | 'setGeometry'

export interface HubGameSummary {
  gameId: string
  // Which game the table plays; a row from before castle omits it and
  // is golf's.
  game?: HubGameName
  status: string
  playerCount: number
  // A waiting table's posted terms, as one line (MoonBase#1633).
  terms?: string
}

export interface HubRoom {
  roomId: string
  players: HubRoomPlayer[]
  games: HubGameSummary[]
  // The surface this room's world stands on (MoonBase#1554). A hub from
  // before it says nothing, and the world is the plane it always was.
  geometry?: Geometry
}

export interface HubSessionReady {
  playerId: string
  resumed: boolean
  roomId?: string
}

// Inbound frames as a discriminated union: the switch narrows each case,
// and a new event is a compile-time hole instead of a silent cast. A
// game envelope's update is opaque here; the game client reads it.
type HubFrame =
  | { event: 'sessionReady'; payload: HubSessionReady }
  | { event: 'roomState'; payload: HubRoom }
  // Acknowledges every leaveRoom; roomId is empty if the session was already outside a room.
  | { event: 'roomLeft'; payload: { roomId: string } }
  | { event: 'roomChat'; payload: ChatMessage }
  | { event: 'roomChatHistory'; payload: { messages: ChatMessage[] } }
  | { event: 'commandRejected'; payload: { reason: string } }
  | { event: HubGameName; payload: { update: Record<string, unknown> } }
  | { event: 'lobby'; payload: { update: LobbyUpdate } }
  | { event: 'voice'; payload: { update: VoiceUpdate } }
  | { event?: undefined; exception: string; payload: { message?: string } }

type HubCommand = 'createRoom' | 'joinRoom' | 'leaveRoom' | 'getRoomState' | 'chat' | 'setName' | 'lobby' | 'voice' | HubGameName

export interface HubStreamCallbacks {
  onConnection?: (connected: boolean) => void
  onSessionReady?: (ready: HubSessionReady) => void
  // Every roomState the hub sends; the hub sends them only to members,
  // so a new roomId always means this player joined (or resumed into)
  // that room.
  onRoom?: (room: HubRoom) => void
  onRoomLeft?: (roomId: string) => void
  onChat?: (message: ChatMessage) => void
  onChatHistory?: (messages: ChatMessage[]) => void
  // An in-band refusal; the stream stays up.
  onRejected?: (reason: string) => void
  // A game envelope's update, exactly one member present.
  onGame?: (game: HubGameName, update: Record<string, unknown>) => void
  // The world's update, in the lobby envelope.
  onLobby?: (update: LobbyUpdate) => void
  // The room's voice, in the voice envelope.
  onVoice?: (update: VoiceUpdate) => void
  // Another connection took this identity's seat (close code 4001): the
  // stream stops rather than take it back; connect() plays here again.
  onSuperseded?: () => void
  // The reconnect loop gave up, or the hub refused the stream outright.
  // A refusal still reconnects, so a later onConnection(true) supersedes
  // it. A SeatConflict is not reported: the next dial reclaims the seat.
  onLost?: (reason: string) => void
}

export interface HubStreamOptions {
  playUrl: string
  // Where the identity lives; one seat per key.
  resumeTokenKey: string
  callbacks?: HubStreamCallbacks
}

export class HubStream {
  private readonly playUrl: string
  private readonly resumeTokenKey: string
  private readonly callbacks: HubStreamCallbacks
  private ws: WebSocket | null = null
  private _playerId: string | null = null
  private closed = false
  private reconnectAttempts = 0
  private reconnectTimeout: number | null = null
  private dialing = false
  private resumeToken: string | null = null

  constructor(options: HubStreamOptions) {
    this.playUrl = options.playUrl
    this.resumeTokenKey = options.resumeTokenKey
    this.callbacks = options.callbacks ?? {}
  }

  // Idempotent while a dial is under way or a socket is live; a redial
  // waiting out its delay happens now instead.
  connect(): void {
    this.closed = false
    this.reconnectAttempts = 0
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout)
      this.reconnectTimeout = null
    }
    const live = this.ws !== null && this.ws.readyState <= WebSocket.OPEN
    if (this.dialing || live) return
    void this.dial()
  }

  disconnect(): void {
    this.closed = true
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout)
      this.reconnectTimeout = null
    }
    // Let go first: the browser's onclose comes later and no longer
    // speaks, so the drop is reported here.
    const ws = this.ws
    this.ws = null
    if (ws?.readyState === WebSocket.OPEN) this.callbacks.onConnection?.(false)
    ws?.close()
  }

  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN
  }

  get playerId(): string | null {
    return this._playerId
  }

  // --- session + socket lifecycle ---

  private async dial(): Promise<void> {
    this.dialing = true
    try {
      // This stream's own player once it has one, so a drop never turns it
      // into whoever another tab stored since; the shared store only seeds
      // the first dial.
      const offered = this.resumeToken ?? safeLocalStorage.get(this.resumeTokenKey)
      const session = await mintHubSession(this.playUrl, offered)
      this.dialing = false
      // Disconnected during the mint: no socket, or a torn-down stream
      // would hold a seat under the live one's playerId.
      if (this.closed) return
      this._playerId = session.playerId
      this.resumeToken = session.resumeToken
      safeLocalStorage.set(this.resumeTokenKey, session.resumeToken)

      const ws = new WebSocket(`${this.playUrl}?ticket=${encodeURIComponent(session.ticket)}`, HUB_SUBPROTOCOL)
      this.ws = ws

      // A socket a disconnect and reconnect replaced has no say.
      ws.onopen = () => {
        if (ws === this.ws) this.callbacks.onConnection?.(true)
      }
      ws.onmessage = event => {
        if (ws !== this.ws) return
        try {
          // The one boundary cast: frames are validated by shape of use,
          // not a runtime schema — unknown events fall through the switch.
          this.handleFrame(JSON.parse(event.data as string) as HubFrame)
        } catch (error) {
          console.error('hub: bad frame', error)
        }
      }
      ws.onclose = event => {
        if (ws !== this.ws) return
        this.callbacks.onConnection?.(false)
        if (this.closed) return
        if (event.code === SUPERSEDED_CLOSE_CODE) {
          this.callbacks.onSuperseded?.()
          return
        }
        // The token survives every close: the mint swaps one it cannot
        // resolve for a fresh identity, so the next dial is never stuck.
        this.scheduleReconnect()
      }
      ws.onerror = () => {
        // onclose follows; nothing useful in the browser error event.
      }
    } catch (error) {
      this.dialing = false
      console.error('hub: dial failed', error)
      this.scheduleReconnect()
    }
  }

  private scheduleReconnect(): void {
    if (this.closed) return
    if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      this.callbacks.onLost?.('Lost connection to the games hub')
      return
    }
    this.reconnectAttempts++
    this.reconnectTimeout = window.setTimeout(() => {
      this.reconnectTimeout = null
      void this.dial()
    }, RECONNECT_DELAY_MS)
  }

  private send(event: HubCommand, payload: unknown): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      console.warn('hub: cannot send, not connected')
      return
    }
    this.ws.send(JSON.stringify({ event, payload }))
  }

  // --- inbound frames ---

  private handleFrame(frame: HubFrame): void {
    if (frame.event === undefined) {
      // A terminal refusal names its shape; the message is for people. A
      // SeatConflict is not a loss: the next dial reclaims the seat.
      if (frame.exception === 'SeatConflict') return
      this.callbacks.onLost?.(frame.payload?.message ?? frame.exception)
      return
    }
    switch (frame.event) {
      case 'sessionReady':
        // Admission, not an open socket, is progress: a refusal comes after
        // the open.
        this.reconnectAttempts = 0
        this._playerId = frame.payload.playerId
        this.callbacks.onSessionReady?.(frame.payload)
        return
      case 'roomState':
        this.callbacks.onRoom?.(frame.payload)
        return
      case 'roomLeft':
        this.callbacks.onRoomLeft?.(frame.payload.roomId)
        return
      case 'roomChat':
        this.callbacks.onChat?.(frame.payload)
        return
      case 'roomChatHistory':
        this.callbacks.onChatHistory?.(frame.payload.messages)
        return
      case 'commandRejected':
        this.callbacks.onRejected?.(frame.payload.reason)
        return
      case 'lobby':
        this.callbacks.onLobby?.(frame.payload.update)
        return
      case 'voice':
        this.callbacks.onVoice?.(frame.payload.update)
        return
      default:
        if (isHubGame(frame.event)) {
          this.callbacks.onGame?.(frame.event, frame.payload.update)
          return
        }
        console.warn('hub: unknown event', frame)
    }
  }

  // --- room commands ---

  createRoom(): void {
    this.send('createRoom', {})
  }

  joinRoom(roomId: string): void {
    this.send('joinRoom', { roomId })
  }

  leaveRoom(): void {
    this.send('leaveRoom', {})
  }

  getRoomState(): void {
    this.send('getRoomState', {})
  }

  // The server trims, validates, and authorizes; this only ships the text.
  chat(text: string): void {
    this.send('chat', { text })
  }

  // The name shown beside this player's id; empty clears it. The hub
  // trims and validates it.
  setName(name: string): void {
    this.send('setName', { name })
  }

  // One move in a game's envelope: {"move": {"<name>": payload}}.
  move(game: HubGameName, name: string, payload: unknown = {}): void {
    this.send(game, { move: { [name]: payload } })
  }

  // One action in the lobby envelope: {"action": {"<name>": payload}}.
  lobby(action: LobbyActionName, payload: unknown = {}): void {
    this.send('lobby', { action: { [action]: payload } })
  }

  // One action in the voice envelope, the same shape.
  voice(action: VoiceAction, payload: unknown = {}): void {
    this.send('voice', { action: { [action]: payload } })
  }
}
