import { act, renderHook } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import type { ReactNode } from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { useLobby } from '../useLobby'
import type { UseLobbyProps } from '../useLobby'
import { FakeWebSocket, admitted, flushAsync, installFakeHub } from '@/test/fakeHub'
import { DISPLAY_NAME_KEY } from '@/utils/displayName'
import { GameState, GAME_CONFIG } from '@/utils/gameClasses'
import { HUB_RESUME_TOKEN_KEY } from '@/utils/hubSession'
import { ShapeType } from '@/types/game'
import { sphereGeometry } from '@/utils/surface'
import type { CastleView } from '@/apps/castle/wire'
import type { GolfView } from '@/apps/golf/wire'
import { HUB_GAMES } from '@/utils/hubStream'
import { QUICK_ROOM_ID } from '@/apps/wordchains/wire'
import type { HubRoom } from '@/utils/hubStream'
import { FakeVoiceDevice } from '@/test/fakeVoice'

// The lobby hook against a scripted hub: the world it joins and re-joins,
// the tables of either game that swap in and out, and the share links,
// with the URL steered alongside.

const waitingView = (gameId = 'G1'): CastleView => ({
  gameId,
  phase: 'waiting',
  players: [{ playerId: 'alice', ready: false, handCount: 0, hand: [], faceUp: [], faceDownCount: 0, out: false, canPlay: false }],
  drawPileCount: 0,
  pileCount: 0,
  run: [],
  finished: []
})

const golfView = (gameId = 'G7'): GolfView => ({
  gameId,
  phase: 'waiting',
  players: [{ playerId: 'alice', cards: [{}, {}, {}, {}], revealedIndexes: [], hasPeeked: false }],
  drawPileCount: 0,
  discardCount: 0,
  allPlayersPeeked: false
})

const roomState = (roomId: string, games: HubRoom['games'] = []): HubRoom => ({
  roomId,
  players: [{ playerId: 'alice', connected: true, gamesPlayed: 0, gamesWon: 0, totalScore: 0 }],
  games
})

describe('useLobby', () => {
  beforeEach(() => {
    installFakeHub()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const mount = (props: UseLobbyProps = {}, path = '/games') => {
    let location = { pathname: path, search: '' }
    const Probe = () => {
      location = useLocation()
      return null
    }
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={[path]}>
        <Probe />
        {children}
      </MemoryRouter>
    )
    const hook = renderHook(() => useLobby(props), { wrapper })
    return { ...hook, pathname: () => location.pathname, search: () => location.search }
  }

  // The renderer's canvas: a GameState with the local player spawned,
  // attached to the hook's world link the way ThoughtsGame does.
  const attachWorld = (hook: ReturnType<typeof mount>) => {
    const gameState = new GameState()
    gameState.localPlayerId = 'local-temp'
    gameState.addPlayer('local-temp', [10, 0, -5], [0.8, 0.2, 0.6], ShapeType.SPHERE)
    act(() => {
      hook.result.current.world.attach(gameState)
    })
    return gameState
  }

  const open = async (props: UseLobbyProps = {}, path = '/games', roomId?: string) => {
    const hook = mount(props, path)
    const gameState = attachWorld(hook)
    let ws!: FakeWebSocket
    await act(async () => {
      ws = await admitted('alice', roomId)
    })
    return { ...hook, ws, gameState }
  }

  const lobbyFrames = (ws: FakeWebSocket) => ws.sentFrames().filter(frame => frame.event === 'lobby')

  it('the chess shortcut creates a room and opens exactly one table after arrival', async () => {
    const { ws } = await open({ quickChess: true }, '/games?play=chess')
    expect(ws.sentFrames().filter(frame => frame.event === 'createRoom')).toHaveLength(1)
    expect(ws.sentFrames().filter(frame => frame.event === 'chess')).toHaveLength(0)
    act(() => ws.receive('roomState', roomState('R1')))
    act(() => ws.receive('roomState', roomState('R1')))
    expect(ws.sentFrames().filter(frame => frame.event === 'chess')).toEqual([
      { event: 'chess', payload: { move: { createGame: {} } } }
    ])
  })

  it('the chess shortcut uses a resumed room without creating another', async () => {
    const { ws } = await open({ quickChess: true }, '/games?play=chess', 'R1')
    act(() => ws.receive('roomState', roomState('R1')))
    expect(ws.sentFrames().filter(frame => frame.event === 'createRoom')).toHaveLength(0)
    expect(ws.lastSent()).toEqual({ event: 'chess', payload: { move: { createGame: {} } } })
  })

  it('the chess shortcut preserves an existing seat, even after it is left', async () => {
    const { ws } = await open({ quickChess: true }, '/games?play=chess', 'R1')
    const seated = roomState('R1')
    seated.players[0].table = { game: 'castle', gameId: 'G1' }
    act(() => ws.receive('roomState', seated))
    act(() => ws.receive('roomState', roomState('R1')))
    expect(ws.sentFrames().filter(frame => frame.event === 'chess')).toHaveLength(0)
  })

  // A quick race (MoonBase#1736): the hub seats the seeker in its public
  // pool, which no room code reaches, so its URL is the shortcut's own.
  describe('quick race', () => {
    const poolState = (games: HubRoom['games'] = []) => roomState(QUICK_ROOM_ID, games)
    const seeks = (ws: FakeWebSocket) =>
      ws.sentFrames().filter(frame => frame.event === 'wordchain' && 'seek' in (frame.payload as { move: object }).move)

    it('the wordchain shortcut seeks once, from no room, without a room of its own', async () => {
      const { ws } = await open({ quickWordchain: true }, '/games?play=wordchain')
      expect(seeks(ws)).toEqual([{ event: 'wordchain', payload: { move: { seek: {} } } }])
      act(() => ws.receive('roomState', poolState()))
      act(() => ws.receive('roomState', poolState()))
      expect(seeks(ws)).toHaveLength(1)
      expect(ws.sentFrames().filter(frame => frame.event === 'createRoom')).toHaveLength(0)
    })

    it('the wordchain shortcut leaves a room of one’s own alone', async () => {
      const { ws } = await open({ quickWordchain: true }, '/games?play=wordchain', 'R1')
      act(() => ws.receive('roomState', roomState('R1')))
      expect(seeks(ws)).toHaveLength(0)
    })

    it('the pool keeps the shortcut’s URL, at its table too', async () => {
      const { ws, pathname, search } = await open({ quickWordchain: true }, '/games?play=wordchain')
      act(() => ws.receive('roomState', poolState()))
      const seeking = { gameId: 'W1', phase: 'waiting', runners: [], racesPlayed: 0, practice: false, seek: { deadlineMs: 1, expired: false } }
      act(() => ws.receive('wordchain', { update: { gameJoined: { view: seeking } } }))
      expect(pathname()).toBe('/games')
      expect(search()).toBe('?play=wordchain')
    })

    // A reload resumes the seat: the shortcut has nothing more to do, then
    // or on any later session.
    it('resumed in the pool, the shortcut sends no seek', async () => {
      const { ws } = await open({ quickWordchain: true }, '/games?play=wordchain', QUICK_ROOM_ID)
      act(() => ws.receive('roomState', poolState()))
      expect(seeks(ws)).toHaveLength(0)
    })

    it('in the pool after a reload, Play again seeks rather than opening a table', async () => {
      const { result, ws } = await open({}, '/games?play=wordchain', QUICK_ROOM_ID)
      act(() => ws.receive('roomState', poolState()))
      const closed = { gameId: 'W1', phase: 'closed', runners: [], racesPlayed: 1, practice: false }
      act(() => ws.receive('wordchain', { update: { gameJoined: { view: closed } } }))
      act(() => result.current.wordchain.playAgain())
      expect(ws.lastSent()).toEqual({ event: 'wordchain', payload: { move: { seek: {} } } })
    })

    it('a quick race from the plaza seeks on the letters asked for', async () => {
      const { result, ws } = await open()
      act(() => result.current.quickRace(4))
      expect(ws.lastSent()).toEqual({ event: 'wordchain', payload: { move: { seek: { letters: 4 } } } })
    })

    // The pool has nothing to stay for once its table is gone.
    it('getting up from a pool table leaves the pool; from a room table, only the table', async () => {
      const { ws } = await open({ quickWordchain: true }, '/games?play=wordchain')
      act(() => ws.receive('roomState', poolState()))
      act(() => ws.receive('wordchain', { update: { gameLeft: { gameId: 'W1' } } }))
      expect(ws.lastSent()).toEqual({ event: 'leaveRoom', payload: {} })

      const other = await open({}, '/games', 'R1')
      act(() => other.ws.receive('roomState', roomState('R1')))
      const before = other.ws.sentFrames().length
      act(() => other.ws.receive('wordchain', { update: { gameLeft: { gameId: 'W2' } } }))
      expect(other.ws.sentFrames().slice(before).filter(frame => frame.event === 'leaveRoom')).toHaveLength(0)
    })
  })

  it("dials with golf's identity and joins the plaza's world once the session is ready", async () => {
    localStorage.setItem(HUB_RESUME_TOKEN_KEY, 'rt-golf')
    const onPlayerIdChange = vi.fn()
    const { result, ws, gameState, pathname } = await open({ onPlayerIdChange })
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>
    expect(fetchMock.mock.calls[0][1].body).toBe('{"resumeToken":"rt-golf"}')
    expect(onPlayerIdChange).toHaveBeenCalledWith('alice')
    expect(result.current.playerId).toBe('alice')
    expect(gameState.localPlayerId).toBe('alice')
    // The join names no room: the hub knows the session's world.
    expect(lobbyFrames(ws)).toEqual([
      { event: 'lobby', payload: { action: { join: { position: [10, 0, -5], color: [0.8, 0.2, 0.6], shape: 0 } } } }
    ])
    expect(result.current.world.isConnected).toBe(true)
    expect(pathname()).toBe('/games')
    // The world's updates reach the renderer's state.
    act(() => ws.receive('lobby', { update: { playerJoined: { player: { playerId: 'bob', position: [1, 0, 1], color: [1, 1, 1], shape: 1 } } } }))
    expect(gameState.players.get('bob')?.shape).toBe(ShapeType.CUBE)
    expect(result.current.room).toBeNull()
  })

  it("a seat resumed in a room joins that room's world once, and the URL names the room", async () => {
    const { result, ws, pathname } = await open({}, '/games', 'R1')
    // Not yet: the room's roomState names the surface its world stands
    // on, and a spawn that is not a point of it is refused.
    expect(lobbyFrames(ws)).toHaveLength(0)
    act(() => ws.receive('roomState', roomState('R1')))
    expect(result.current.room?.roomId).toBe('R1')
    expect(pathname()).toBe('/games/room/R1')
    // And only the once: the hub refuses a second join as already in
    // the world.
    expect(lobbyFrames(ws)).toHaveLength(1)
    expect(result.current.notice).toBe('')
  })

  // The world a seat joins has a shape, and the spawn has to be a point
  // of it or the hub refuses the join outright: a room's surface arrives
  // with its roomState, and the plaza is always flat however round the
  // room being left was.
  it('spawns on the surface of whatever world it is joining', async () => {
    const { ws } = await open({}, '/games', 'R1')
    const sphere = { ...roomState('R1'), geometry: sphereGeometry(53) }
    act(() => ws.receive('roomState', sphere))
    const spawn = (frame: { payload: { action: Record<string, { position: number[] }> } }) =>
      frame.payload.action.join.position
    const intoRoom = spawn(lobbyFrames(ws)[0] as never)
    expect(Math.hypot(...intoRoom)).toBeCloseTo(53, 6)

    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    const intoPlaza = spawn(lobbyFrames(ws).at(-1) as never)
    expect(lobbyFrames(ws)).toHaveLength(2)
    expect(intoPlaza[1]).toBe(0)
    expect(Math.abs(intoPlaza[0])).toBeLessThanOrEqual(GAME_CONFIG.worldBoundary)
    expect(Math.abs(intoPlaza[2])).toBeLessThanOrEqual(GAME_CONFIG.worldBoundary)
  })

  it('a room change re-joins the world, and the URL follows the room', async () => {
    const { result, ws, pathname } = await open()
    act(() => result.current.createRoom())
    expect(ws.lastSent()).toEqual({ event: 'createRoom', payload: {} })
    act(() => ws.receive('roomState', roomState('R1')))
    expect(pathname()).toBe('/games/room/R1')
    expect(result.current.room?.roomId).toBe('R1')
    // One join for the plaza, one for the room's world.
    expect(lobbyFrames(ws).filter(frame => 'join' in (frame.payload.action as object))).toHaveLength(2)
    // Members changing is not a room change.
    act(() => ws.receive('roomState', { ...roomState('R1'), players: [] }))
    expect(lobbyFrames(ws)).toHaveLength(2)

    act(() => result.current.leaveRoom())
    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    expect(pathname()).toBe('/games')
    expect(result.current.room).toBeNull()
    expect(lobbyFrames(ws)).toHaveLength(3)
  })

  // Every game's table speaks in its own envelope: open, and join by id.
  it.each(HUB_GAMES)('opens and joins a %s table in its own envelope', async game => {
    const { result, ws } = await open()
    act(() => ws.receive('roomState', roomState('R1')))
    act(() => result.current[game].createTable())
    expect(ws.lastSent()).toEqual({ event: game, payload: { move: { createGame: {} } } })
    act(() => result.current[game].joinTable('T1'))
    expect(ws.lastSent()).toEqual({ event: game, payload: { move: { joinGame: { gameId: 'T1' } } } })
  })

  it('a castle table swaps in on gameJoined and out on gameLeft, the URL naming the table', async () => {
    const { result, ws, pathname } = await open()
    act(() => ws.receive('roomState', roomState('R1')))
    act(() => result.current.castle.createTable())
    expect(ws.lastSent()).toEqual({ event: 'castle', payload: { move: { createGame: {} } } })
    act(() => ws.receive('castle', { update: { gameJoined: { view: waitingView() } } }))
    expect(result.current.castle.view?.gameId).toBe('G1')
    expect(pathname()).toBe('/games/room/R1/table/G1')
    // The world is still up underneath.
    expect(result.current.world.isConnected).toBe(true)

    act(() => result.current.castle.leaveTable())
    expect(ws.lastSent()).toEqual({ event: 'castle', payload: { move: { leaveGame: {} } } })
    act(() => ws.receive('castle', { update: { gameLeft: { gameId: 'G1' } } }))
    expect(result.current.castle.view).toBeNull()
    expect(pathname()).toBe('/games/room/R1')

    // A room left with the table still up takes the table too.
    act(() => ws.receive('castle', { update: { gameJoined: { view: waitingView() } } }))
    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    expect(result.current.castle.view).toBeNull()
  })

  // A game the hub hosts but this page predates (the hub deployed first)
  // is left out of the room rather than breaking the lobby.
  it("leaves out a table of a game this page doesn't know", async () => {
    const { result, ws } = await open()
    const games = [
      { gameId: 'G1', game: 'castle', status: 'waiting', playerCount: 1 },
      { gameId: 'X1', game: 'canasta', status: 'waiting', playerCount: 1 }
    ] as unknown as HubRoom['games']
    act(() => ws.receive('roomState', roomState('R1', games)))
    expect(result.current.room?.games.map(table => table.gameId)).toEqual(['G1'])
  })

  it("a share link to a game this page doesn't know asks for a reload", async () => {
    const { result, ws } = await open({ permalinkRoomId: 'R1', permalinkGameId: 'X1' }, '/games/room/R1/table/X1')
    const games = [{ gameId: 'X1', game: 'canasta', status: 'waiting', playerCount: 1 }] as unknown as HubRoom['games']
    act(() => ws.receive('roomState', roomState('R1', games)))
    expect(result.current.notice).toBe('Table X1 is a game this page does not know yet: reload to play it')
    expect(ws.sentFrames().some(frame => frame.event === 'canasta')).toBe(false)
  })

  // A summary from before the game was named is golf's.
  it("a share link to a table that names no game sits at it as golf's", async () => {
    const { ws } = await open({ permalinkRoomId: 'R1', permalinkGameId: 'G4' }, '/games/room/R1/table/G4')
    act(() => ws.receive('roomState', roomState('R1', [{ gameId: 'G4', status: 'waiting', playerCount: 1 }])))
    expect(ws.lastSent()).toEqual({ event: 'golf', payload: { move: { joinGame: { gameId: 'G4' } } } })
  })

  it('a golf table swaps in the same way, on its own envelope, and the world stays up', async () => {
    const { result, ws, pathname } = await open()
    act(() => ws.receive('roomState', roomState('R1')))
    act(() => result.current.golf.createTable())
    expect(ws.lastSent()).toEqual({ event: 'golf', payload: { move: { createGame: {} } } })
    act(() => ws.receive('golf', { update: { gameJoined: { view: golfView('G9') } } }))
    expect(result.current.golf.view?.id).toBe('G9')
    expect(result.current.castle.view).toBeNull()
    expect(pathname()).toBe('/games/room/R1/table/G9')
    expect(result.current.world.isConnected).toBe(true)

    act(() => result.current.golf.leaveTable())
    expect(ws.lastSent()).toEqual({ event: 'golf', payload: { move: { leaveGame: {} } } })
    act(() => ws.receive('golf', { update: { gameLeft: { gameId: 'G9' } } }))
    expect(result.current.golf.view).toBeNull()
    expect(pathname()).toBe('/games/room/R1')
  })

  it('a rummy table swaps in on its own envelope, names the table in the URL, and a reconnect drops it', async () => {
    const { result, ws, pathname } = await open()
    act(() => ws.receive('roomState', roomState('R1')))
    act(() => result.current.rummy.createTable())
    expect(ws.lastSent()).toEqual({ event: 'rummy', payload: { move: { createGame: {} } } })
    const rummyView = { gameId: 'M1', phase: 'waiting', players: [], stockCount: 0, canDrawStock: false, discardCount: 0, melds: [] }
    act(() => ws.receive('rummy', { update: { gameJoined: { view: rummyView } } }))
    expect(result.current.rummy.view?.gameId).toBe('M1')
    expect(result.current.castle.view).toBeNull()
    expect(result.current.golf.view).toBeNull()
    expect(pathname()).toBe('/games/room/R1/table/M1')
    expect(result.current.world.isConnected).toBe(true)
    // Its moves ride its envelope, as the wire spells them.
    act(() => result.current.rummy.drawStock())
    expect(ws.lastSent()).toEqual({ event: 'rummy', payload: { move: { drawStock: {} } } })
    // A refusal frees the ask, whichever game asked.
    act(() => result.current.rummy.playAgain())
    expect(result.current.rummy.opening).toBe(true)
    act(() => ws.receive('commandRejected', { reason: 'leave your current game first' }))
    expect(result.current.rummy.opening).toBe(false)

    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    expect(result.current.rummy.view).toBeNull()
  })

  it('a share link to a rummy table sits at it in rummy’s envelope', async () => {
    const { ws } = await open({ permalinkRoomId: 'R1', permalinkGameId: 'M1' }, '/games/room/R1/table/M1')
    act(() => ws.receive('roomState', roomState('R1', [{ gameId: 'M1', game: 'rummy', status: 'waiting', playerCount: 1 }])))
    expect(ws.lastSent()).toEqual({ event: 'rummy', payload: { move: { joinGame: { gameId: 'M1' } } } })
  })

  it('a chess table swaps in on its own envelope, and its moves ride it', async () => {
    const { result, ws, pathname } = await open()
    act(() => ws.receive('roomState', roomState('R1')))
    act(() => result.current.chess.createTable())
    expect(ws.lastSent()).toEqual({ event: 'chess', payload: { move: { createGame: {} } } })
    const chessView = { gameId: 'K1', phase: 'waiting', players: [], moves: [], inCheck: false, legalMoves: [] }
    act(() => ws.receive('chess', { update: { gameJoined: { view: chessView } } }))
    expect(result.current.chess.view?.gameId).toBe('K1')
    expect(result.current.rummy.view).toBeNull()
    expect(pathname()).toBe('/games/room/R1/table/K1')
    act(() => result.current.chess.startTable({ initialSeconds: 60, incrementSeconds: 0 }))
    expect(ws.lastSent()).toEqual({ event: 'chess', payload: { move: { startGame: { initialSeconds: 60, incrementSeconds: 0 } } } })
    act(() => result.current.chess.play('e2e4'))
    expect(ws.lastSent()).toEqual({ event: 'chess', payload: { move: { play: { uci: 'e2e4' } } } })
    act(() => result.current.chess.resign())
    expect(ws.lastSent()).toEqual({ event: 'chess', payload: { move: { resign: {} } } })
    act(() => result.current.chess.playAgain())
    act(() => ws.receive('commandRejected', { reason: 'leave your current game first' }))
    expect(result.current.chess.opening).toBe(false)
    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    expect(result.current.chess.view).toBeNull()
  })

  it('a share link to a chess table sits at it in chess’s envelope', async () => {
    const { ws } = await open({ permalinkRoomId: 'R1', permalinkGameId: 'K1' }, '/games/room/R1/table/K1')
    act(() => ws.receive('roomState', roomState('R1', [{ gameId: 'K1', game: 'chess', status: 'waiting', playerCount: 1 }])))
    expect(ws.lastSent()).toEqual({ event: 'chess', payload: { move: { joinGame: { gameId: 'K1' } } } })
  })

  // A watched table that goes before it starts (MoonBase#1633) sends its
  // watchers gameLeft, as a seat's leave does.
  it('watches a chess table in chess’s envelope, and puts it away on gameLeft', async () => {
    const { result, ws, pathname } = await open()
    const listed = [{ gameId: 'K1', game: 'chess' as const, status: 'playing', playerCount: 2 }]
    act(() => ws.receive('roomState', roomState('R1', listed)))
    act(() => result.current.chess.watchTable('K1'))
    expect(ws.lastSent()).toEqual({ event: 'chess', payload: { move: { watch: { gameId: 'K1' } } } })
    const watched = { gameId: 'K1', phase: 'waiting', players: [{ playerId: 'bob' }], moves: [], inCheck: false, legalMoves: [] }
    act(() => ws.receive('chess', { update: { gameState: { view: watched } } }))
    expect(result.current.chess.watching).toBe(true)
    act(() => ws.receive('chess', { update: { gameLeft: { gameId: 'K1' } } }))
    expect(result.current.chess.view).toBeNull()
    expect(pathname()).toBe('/games/room/R1')
  })

  it('a pong table swaps in on its own envelope, and its paddle rides it', async () => {
    const { result, ws, pathname } = await open()
    act(() => ws.receive('roomState', roomState('R1')))
    act(() => result.current.pong.createTable())
    expect(ws.lastSent()).toEqual({ event: 'pong', payload: { move: { createGame: {} } } })
    const pongView = { gameId: 'P1', phase: 'waiting', players: [], scoreSheet: [] }
    act(() => ws.receive('pong', { update: { gameJoined: { view: pongView } } }))
    expect(result.current.pong.view?.gameId).toBe('P1')
    expect(pathname()).toBe('/games/room/R1/table/P1')
    act(() => result.current.pong.aim(0, 120))
    expect(ws.lastSent()).toEqual({ event: 'pong', payload: { move: { paddle: { x: 0, y: 120 } } } })
    act(() => result.current.pong.addBot(2))
    act(() => ws.receive('commandRejected', { reason: 'no bot here' }))
    expect(result.current.pong.seating).toBe(false)
    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    expect(result.current.pong.view).toBeNull()
  })

  it('a share link to a pong table sits at it in pong’s envelope', async () => {
    const { ws } = await open({ permalinkRoomId: 'R1', permalinkGameId: 'P1' }, '/games/room/R1/table/P1')
    act(() => ws.receive('roomState', roomState('R1', [{ gameId: 'P1', game: 'pong', status: 'waiting', playerCount: 1 }])))
    expect(ws.lastSent()).toEqual({ event: 'pong', payload: { move: { joinGame: { gameId: 'P1' } } } })
  })

  it('a spades table swaps in on its own envelope, and its bids ride it', async () => {
    const { result, ws, pathname } = await open()
    act(() => ws.receive('roomState', roomState('R1')))
    act(() => result.current.spades.createTable())
    expect(ws.lastSent()).toEqual({ event: 'spades', payload: { move: { createGame: {} } } })
    const spadesView = { gameId: 'S1', phase: 'waiting', players: [], handNumber: 0, trick: [], spadesBroken: false, legal: [], teams: [], hands: [] }
    act(() => ws.receive('spades', { update: { gameJoined: { view: spadesView } } }))
    expect(result.current.spades.view?.gameId).toBe('S1')
    expect(pathname()).toBe('/games/room/R1/table/S1')
    act(() => result.current.spades.bid(4))
    expect(ws.lastSent()).toEqual({ event: 'spades', payload: { move: { bid: { tricks: 4 } } } })
    act(() => ws.receive('commandRejected', { reason: 'not your bid' }))
    expect(result.current.spades.sending).toBe(false)
    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    expect(result.current.spades.view).toBeNull()
  })

  it('a wordchain table swaps in on its own envelope, and its words and refusals ride it', async () => {
    const { result, ws, pathname } = await open()
    act(() => ws.receive('roomState', roomState('R1')))
    act(() => result.current.wordchain.createTable())
    expect(ws.lastSent()).toEqual({ event: 'wordchain', payload: { move: { createGame: {} } } })
    const wordchainView = { gameId: 'W1', phase: 'racing', start: 'cold', target: 'warm', par: 5, runners: [], racesPlayed: 0, practice: false }
    act(() => ws.receive('wordchain', { update: { gameJoined: { view: wordchainView } } }))
    expect(result.current.wordchain.view?.gameId).toBe('W1')
    expect(pathname()).toBe('/games/room/R1/table/W1')
    act(() => result.current.wordchain.play('cord'))
    expect(ws.lastSent()).toEqual({ event: 'wordchain', payload: { move: { play: { word: 'cord' } } } })
    act(() => result.current.wordchain.retract())
    expect(ws.lastSent()).toEqual({ event: 'wordchain', payload: { move: { retract: {} } } })
    act(() => ws.receive('commandRejected', { reason: '"cxrd" is not a word here' }))
    expect(result.current.wordchain.sending).toBe(false)
    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    expect(result.current.wordchain.view).toBeNull()
  })

  it('a share link to a spades table sits at it in spades’ envelope', async () => {
    const { ws } = await open({ permalinkRoomId: 'R1', permalinkGameId: 'S1' }, '/games/room/R1/table/S1')
    act(() => ws.receive('roomState', roomState('R1', [{ gameId: 'S1', game: 'spades', status: 'waiting', playerCount: 1 }])))
    expect(ws.lastSent()).toEqual({ event: 'spades', payload: { move: { joinGame: { gameId: 'S1' } } } })
  })

  it('joining a listed golf table sends its join, and the table answers', async () => {
    const { result, ws } = await open()
    act(() => ws.receive('roomState', roomState('R1', [{ gameId: 'G7', game: 'golf', status: 'waiting', playerCount: 1 }])))
    act(() => result.current.golf.joinTable('G7'))
    expect(ws.lastSent()).toEqual({ event: 'golf', payload: { move: { joinGame: { gameId: 'G7' } } } })
  })

  it('a resume that finds a golf seat held puts the table up, and leaving the room takes it down', async () => {
    const { result, ws, pathname } = await open({}, '/games', 'R1')
    act(() => ws.receive('golf', { update: { gameJoined: { view: golfView('G7') } } }))
    expect(result.current.golf.view?.id).toBe('G7')
    expect(pathname()).toBe('/games/room/R1/table/G7')
    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    expect(result.current.golf.view).toBeNull()
    expect(pathname()).toBe('/games')
  })

  it('a share link joins the room, then sits at its castle table', async () => {
    const { ws, pathname } = await open({ permalinkRoomId: 'R1', permalinkGameId: 'G1' }, '/games/room/R1/table/G1')
    expect(ws.lastSent()).toEqual({ event: 'joinRoom', payload: { roomId: 'R1' } })
    // No plaza join while the link is pending: the room's world is next.
    expect(lobbyFrames(ws)).toHaveLength(0)
    act(() => ws.receive('roomState', roomState('R1', [{ gameId: 'G1', game: 'castle', status: 'waiting', playerCount: 1 }])))
    expect(lobbyFrames(ws)).toHaveLength(1)
    expect(ws.lastSent()).toEqual({ event: 'castle', payload: { move: { joinGame: { gameId: 'G1' } } } })
    act(() => ws.receive('castle', { update: { gameJoined: { view: waitingView() } } }))
    expect(pathname()).toBe('/games/room/R1/table/G1')
  })

  it('a share link to a golf table sits at it; to a table in play or gone, it stays in the room and says so', async () => {
    const golf = await open({ permalinkRoomId: 'R1', permalinkGameId: 'G7' }, '/games/room/R1/table/G7')
    act(() => golf.ws.receive('roomState', roomState('R1', [{ gameId: 'G7', game: 'golf', status: 'waiting', playerCount: 1 }])))
    expect(golf.ws.lastSent()).toEqual({ event: 'golf', payload: { move: { joinGame: { gameId: 'G7' } } } })
    act(() => golf.ws.receive('golf', { update: { gameJoined: { view: golfView('G7') } } }))
    expect(golf.result.current.golf.view?.id).toBe('G7')
    expect(golf.pathname()).toBe('/games/room/R1/table/G7')
    golf.unmount()

    installFakeHub()
    const gone = await open({ permalinkRoomId: 'R2', permalinkGameId: 'G2' }, '/games/room/R2/table/G2')
    act(() => gone.ws.receive('roomState', roomState('R2', [{ gameId: 'G2', game: 'castle', status: 'playing', playerCount: 2 }])))
    expect(gone.result.current.notice).toBe('Table G2 is in play')
    expect(gone.pathname()).toBe('/games/room/R2')
    expect(gone.ws.sentFrames().some(frame => frame.event === 'castle')).toBe(false)
    gone.unmount()

    installFakeHub()
    const busy = await open({ permalinkRoomId: 'R3', permalinkGameId: 'G3' }, '/games/room/R3/table/G3')
    act(() => busy.ws.receive('roomState', roomState('R3', [{ gameId: 'G3', game: 'golf', status: 'playing', playerCount: 2 }])))
    expect(busy.result.current.notice).toBe('Table G3 is in play')
    expect(busy.ws.sentFrames().some(frame => frame.event === 'golf')).toBe(false)
  })

  it('a share link into the room the seat resumed in keeps the seat: no leave, one join, then the table', async () => {
    const { ws, pathname } = await open({ permalinkRoomId: 'R1', permalinkGameId: 'G1' }, '/games/room/R1/table/G1', 'R1')
    expect(ws.sentFrames().some(frame => frame.event === 'leaveRoom' || frame.event === 'joinRoom')).toBe(false)
    expect(lobbyFrames(ws)).toHaveLength(0)
    act(() => ws.receive('roomState', roomState('R1', [{ gameId: 'G1', game: 'castle', status: 'waiting', playerCount: 1 }])))
    expect(lobbyFrames(ws)).toHaveLength(1)
    expect(ws.lastSent()).toEqual({ event: 'castle', payload: { move: { joinGame: { gameId: 'G1' } } } })
    // The link's URL stands until the table answers.
    expect(pathname()).toBe('/games/room/R1/table/G1')
  })

  it("a resumed session in another room leaves it for the linked one, through the hub's own order", async () => {
    const { result, ws, pathname } = await open({ permalinkRoomId: 'R2' }, '/games/room/R2', 'R1')
    // The resumed room's state says whether its table holds the player;
    // not seated, the session leaves for the linked room.
    expect(ws.sentFrames().some(frame => frame.event === 'leaveRoom')).toBe(false)
    // Another player's seat is not this one's.
    const othersSeated = roomState('R1')
    othersSeated.players.push({ ...othersSeated.players[0], playerId: 'bob', table: { game: 'chess', gameId: 'C1' } })
    act(() => ws.receive('roomState', othersSeated))
    expect(ws.lastSent()).toEqual({ event: 'leaveRoom', payload: {} })
    // The resumed room's state keeps coming until the hub's roomLeft; one leave.
    act(() => ws.receive('roomState', othersSeated))
    expect(ws.sentFrames().filter(frame => frame.event === 'leaveRoom')).toHaveLength(1)
    expect(result.current.room?.roomId).toBe('R1')
    expect(pathname()).toBe('/games/room/R2')
    expect(lobbyFrames(ws)).toHaveLength(0)
    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    expect(ws.lastSent()).toEqual({ event: 'joinRoom', payload: { roomId: 'R2' } })
    expect(lobbyFrames(ws)).toHaveLength(0)
    act(() => ws.receive('roomState', roomState('R2')))
    expect(result.current.room?.roomId).toBe('R2')
    expect(pathname()).toBe('/games/room/R2')
    expect(lobbyFrames(ws)).toHaveLength(1)
    expect(result.current.notice).toBe('')
  })

  it('a share link the hub refuses lands in the plaza, its world joined', async () => {
    const { result, ws, pathname } = await open({ permalinkRoomId: 'BOGUS0' }, '/games/room/BOGUS0')
    expect(ws.lastSent()).toEqual({ event: 'joinRoom', payload: { roomId: 'BOGUS0' } })
    expect(lobbyFrames(ws)).toHaveLength(0)
    act(() => ws.receive('commandRejected', { reason: 'room unavailable or already in a room' }))
    expect(pathname()).toBe('/games')
    expect(lobbyFrames(ws)).toHaveLength(1)
    expect(result.current.world.isConnected).toBe(true)
    // The hub's reason is for a seat still in a room; this one is not.
    expect(result.current.notice).toBe('Room BOGUS0 is gone')
    expect(result.current.chat.rejection?.reason).toBe('room unavailable or already in a room')
    // Creating a room from here is an ordinary room change.
    act(() => ws.receive('roomState', roomState('R1')))
    expect(lobbyFrames(ws)).toHaveLength(2)
  })

  it('a seat reaped while away rejoins the room its link names, world and all', async () => {
    // In R1, the socket drops, and the seat is gone by the time the
    // redial lands: the new session starts in the plaza.
    const { result, ws, pathname } = await open({ permalinkRoomId: 'R1' }, '/games/room/R1', 'R1')
    act(() => ws.receive('roomState', roomState('R1')))
    expect(lobbyFrames(ws)).toHaveLength(1)
    act(() => ws.close())
    expect(result.current.world.isConnected).toBe(false)
    act(() => result.current.world.reconnect())
    let again!: FakeWebSocket
    await act(async () => {
      again = await admitted('alice')
    })
    expect(again.lastSent()).toEqual({ event: 'joinRoom', payload: { roomId: 'R1' } })
    expect(lobbyFrames(again)).toHaveLength(0)
    act(() => again.receive('roomState', roomState('R1')))
    expect(lobbyFrames(again)).toHaveLength(1)
    expect(result.current.world.isConnected).toBe(true)
    expect(pathname()).toBe('/games/room/R1')
  })

  it('a reload at a table waits for the seat to come back rather than sitting twice', async () => {
    const { result, ws, pathname } = await open({ permalinkRoomId: 'R1', permalinkGameId: 'G1' }, '/games/room/R1/table/G1', 'R1')
    const seated = roomState('R1', [{ gameId: 'G1', game: 'castle', status: 'playing', playerCount: 2 }])
    seated.players[0] = { ...seated.players[0], table: { game: 'castle', gameId: 'G1' } }
    act(() => ws.receive('roomState', seated))
    expect(ws.sentFrames().some(frame => frame.event === 'castle')).toBe(false)
    expect(result.current.notice).toBe('')
    act(() => ws.receive('castle', { update: { gameJoined: { view: { ...waitingView(), phase: 'playing' } } } }))
    expect(result.current.castle.view?.gameId).toBe('G1')
    expect(pathname()).toBe('/games/room/R1/table/G1')
    expect(lobbyFrames(ws)).toHaveLength(1)
  })

  it('a refusal lets a castle table be asked for again', async () => {
    const { result, ws } = await open()
    act(() => ws.receive('roomState', roomState('R1')))
    act(() => result.current.castle.playAgain())
    expect(result.current.castle.opening).toBe(true)
    // The hub refused something; nothing was created, so the button is
    // not spent.
    act(() => ws.receive('commandRejected', { reason: 'storage unavailable; try again' }))
    expect(result.current.castle.opening).toBe(false)
  })

  it("chat is merged by id, and is the room's", async () => {
    const { result, ws } = await open()
    act(() => ws.receive('roomState', roomState('R1')))
    const message = { messageId: 3, playerId: 'bob', text: 'hi', sentAtUnixMillis: 1 }
    act(() => ws.receive('roomChatHistory', { messages: [message] }))
    expect(result.current.chat.replayUpTo).toBe(3)
    act(() => ws.receive('roomChat', message))
    expect(result.current.chat.messages).toHaveLength(1)
    act(() => result.current.sendChat('hello'))
    expect(ws.lastSent()).toEqual({ event: 'chat', payload: { text: 'hello' } })
    act(() => ws.receive('commandRejected', { reason: 'slow down' }))
    expect(result.current.chat.rejection).toEqual({ seq: 1, reason: 'slow down' })
    act(() => ws.receive('roomState', roomState('R2')))
    expect(result.current.chat).toEqual({ messages: [], replayUpTo: 0, rejection: null })
    act(() => ws.receive('roomChat', message))
    act(() => ws.receive('roomLeft', { roomId: 'R2' }))
    expect(result.current.chat.messages).toEqual([])
  })

  it('a session ready without a seat drops the table it had', async () => {
    vi.useFakeTimers()
    try {
      const { result } = mount()
      let ws!: FakeWebSocket
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
        ws = FakeWebSocket.instances[0]
        ws.open()
        ws.receive('sessionReady', { playerId: 'alice', resumed: false })
      })
      act(() => ws.receive('roomState', roomState('R1')))
      act(() => ws.receive('golf', { update: { gameJoined: { view: golfView('G7') } } }))
      expect(result.current.golf.view).not.toBeNull()
      act(() => ws.close())
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000)
      })
      // The next admission finds the grace expired and the seat gone,
      // so no gameJoined follows.
      const next = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]
      act(() => {
        next.open()
        next.receive('sessionReady', { playerId: 'alice', resumed: true, roomId: 'R1' })
      })
      expect(result.current.golf.view).toBeNull()
      // A seat that survived comes back as gameJoined and is the table again.
      act(() => next.receive('golf', { update: { gameJoined: { view: golfView('G7') } } }))
      expect(result.current.golf.view?.id).toBe('G7')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a reconnect that lands outside the room drops the room it was showing', async () => {
    vi.useFakeTimers()
    try {
      const { result, pathname } = mount({ permalinkRoomId: 'R1' }, '/games/room/R1')
      let ws!: FakeWebSocket
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
        ws = FakeWebSocket.instances[0]
        ws.open()
        ws.receive('sessionReady', { playerId: 'alice', resumed: true, roomId: 'R1' })
      })
      act(() => ws.receive('roomState', roomState('R1')))
      act(() => ws.receive('roomChat', { messageId: 1, playerId: 'bob', text: 'hi', sentAtUnixMillis: 1 }))
      expect(result.current.room?.roomId).toBe('R1')
      act(() => ws.close())
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000)
      })
      // The room was reaped while the seat was away: the hub admits the
      // session into the plaza, and the link's room is refused.
      const next = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]
      act(() => {
        next.open()
        next.receive('sessionReady', { playerId: 'alice', resumed: true })
      })
      expect(result.current.room).toBeNull()
      expect(result.current.chat.messages).toEqual([])
      expect(next.lastSent()).toEqual({ event: 'joinRoom', payload: { roomId: 'R1' } })
      act(() => next.receive('commandRejected', { reason: 'room not found' }))
      expect(result.current.room).toBeNull()
      expect(result.current.notice).toBe('Room R1 is gone')
      expect(pathname()).toBe('/games')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a reconnect back into the same room keeps the room on screen', async () => {
    vi.useFakeTimers()
    try {
      const { result } = mount()
      let ws!: FakeWebSocket
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
        ws = FakeWebSocket.instances[0]
        ws.open()
        ws.receive('sessionReady', { playerId: 'alice', resumed: false })
      })
      act(() => ws.receive('roomState', roomState('R1')))
      act(() => ws.close())
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000)
      })
      const next = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]
      act(() => {
        next.open()
        next.receive('sessionReady', { playerId: 'alice', resumed: true, roomId: 'R1' })
      })
      expect(result.current.room?.roomId).toBe('R1')
    } finally {
      vi.useRealTimers()
    }
  })

  // A link to another room, opened in a new tab mid-game, must not cost the
  // player their seat: they stay at the table and are told why.
  it('a resumed session seated at a table stays in its room rather than follow a link', async () => {
    const { result, ws, pathname } = await open({ permalinkRoomId: 'R2' }, '/games/room/R2', 'R1')
    const seated = roomState('R1')
    seated.players[0].table = { game: 'chess', gameId: 'C1' }
    act(() => ws.receive('roomState', seated))
    expect(ws.sentFrames().some(frame => frame.event === 'leaveRoom' || frame.event === 'joinRoom')).toBe(false)
    expect(result.current.room?.roomId).toBe('R1')
    expect(pathname()).toBe('/games/room/R1')
    expect(result.current.roomLink).toEqual({ roomId: 'R2', gameId: null })
    expect(result.current.notice).toBe('')
    // Staying, the room's world is joined as on any resume.
    expect(lobbyFrames(ws)).toHaveLength(1)
  })

  const seatedInR1WithLinkToR2 = async (gameId?: string) => {
    const path = gameId === undefined ? '/games/room/R2' : `/games/room/R2/table/${gameId}`
    const opened = await open({ permalinkRoomId: 'R2', permalinkGameId: gameId }, path, 'R1')
    const seated = roomState('R1')
    seated.players[0].table = { game: 'chess', gameId: 'C1' }
    // The hub's resume order: the room, then the seat's table.
    act(() => opened.ws.receive('roomState', seated))
    const table = { gameId: 'C1', phase: 'playing', players: [{ playerId: 'alice' }, { playerId: 'bob' }], moves: [], inCheck: false, legalMoves: [] }
    act(() => opened.ws.receive('chess', { update: { gameJoined: { view: table } } }))
    return opened
  }

  it("following a seated session's room link gives up the table for the linked room in one go", async () => {
    const { result, ws, pathname } = await seatedInR1WithLinkToR2()
    act(() => result.current.followRoomLink())
    expect(result.current.roomLink).toBeNull()
    expect(ws.lastSent()).toEqual({ event: 'leaveRoom', payload: {} })
    expect(pathname()).toBe('/games/room/R2')
    // The hub's order: the table's gameLeft, the room without the seat,
    // then roomLeft. A move the table still had queued is refused on the
    // way; that is not the link failing.
    act(() => ws.receive('chess', { update: { gameLeft: { gameId: 'C1' } } }))
    expect(pathname()).toBe('/games/room/R2')
    act(() => ws.receive('commandRejected', { reason: 'not at a table' }))
    act(() => ws.receive('roomState', roomState('R1')))
    expect(ws.sentFrames().filter(frame => frame.event === 'leaveRoom')).toHaveLength(1)
    expect(pathname()).toBe('/games/room/R2')
    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    expect(ws.lastSent()).toEqual({ event: 'joinRoom', payload: { roomId: 'R2' } })
    act(() => ws.receive('roomState', roomState('R2')))
    expect(result.current.room?.roomId).toBe('R2')
    expect(pathname()).toBe('/games/room/R2')
  })

  it("a followed room link's table is sat at in the linked room", async () => {
    const { result, ws, pathname } = await seatedInR1WithLinkToR2('T9')
    expect(result.current.roomLink).toEqual({ roomId: 'R2', gameId: 'T9' })
    act(() => result.current.followRoomLink())
    expect(pathname()).toBe('/games/room/R2/table/T9')
    act(() => ws.receive('chess', { update: { gameLeft: { gameId: 'C1' } } }))
    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    act(() => ws.receive('roomState', roomState('R2', [{ gameId: 'T9', game: 'castle', status: 'waiting', playerCount: 1 }])))
    expect(ws.lastSent()).toEqual({ event: 'castle', payload: { move: { joinGame: { gameId: 'T9' } } } })
  })

  it('following twice before a render leaves once', async () => {
    const { result, ws } = await seatedInR1WithLinkToR2()
    const follow = result.current.followRoomLink
    act(() => {
      follow()
      follow()
    })
    expect(ws.sentFrames().filter(frame => frame.event === 'leaveRoom')).toHaveLength(1)
  })

  // The hub acknowledges every leaveRoom, naming no room when the session was
  // already outside one (MoonBase#1802).
  it("a repeated leave's empty acknowledgement leaves the plaza as it was", async () => {
    const { result, ws, pathname } = await open()
    act(() => ws.receive('roomState', roomState('R1')))
    act(() => {
      result.current.leaveRoom()
      result.current.leaveRoom()
    })
    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    expect(lobbyFrames(ws)).toHaveLength(3)
    act(() => ws.receive('roomLeft', { roomId: '' }))
    expect(pathname()).toBe('/games')
    expect(result.current.room).toBeNull()
    expect(result.current.notice).toBe('')
    expect(result.current.chat.rejection).toBeNull()
    expect(lobbyFrames(ws)).toHaveLength(3)
  })

  // The control: the hub's word that the session is in no room still clears
  // a room this page was showing.
  it('an empty acknowledgement clears a room the page still shows', async () => {
    const { result, ws, pathname } = await open()
    act(() => ws.receive('roomState', roomState('R1')))
    act(() => ws.receive('roomLeft', { roomId: '' }))
    expect(result.current.room).toBeNull()
    expect(pathname()).toBe('/games')
    expect(lobbyFrames(ws)).toHaveLength(3)
  })

  it("an empty acknowledgement during a room link's switch joins the linked room once", async () => {
    const { result, ws, pathname } = await seatedInR1WithLinkToR2()
    act(() => result.current.followRoomLink())
    // A Leave pressed while the switch is under way.
    act(() => result.current.leaveRoom())
    act(() => ws.receive('chess', { update: { gameLeft: { gameId: 'C1' } } }))
    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    act(() => ws.receive('roomLeft', { roomId: '' }))
    expect(ws.sentFrames().filter(frame => frame.event === 'joinRoom')).toEqual([
      { event: 'joinRoom', payload: { roomId: 'R2' } }
    ])
    act(() => ws.receive('roomState', roomState('R2')))
    expect(result.current.room?.roomId).toBe('R2')
    expect(pathname()).toBe('/games/room/R2')
  })

  it('a room link goes with the room it was offered in', async () => {
    const { result, ws } = await seatedInR1WithLinkToR2()
    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    expect(result.current.roomLink).toBeNull()
  })

  it('staying put drops the room link and sends nothing', async () => {
    const { result, ws } = await seatedInR1WithLinkToR2()
    const sent = ws.sent.length
    act(() => result.current.stayInRoom())
    expect(result.current.roomLink).toBeNull()
    expect(ws.sent.length).toBe(sent)
  })

  it('a room link goes with the session it was offered in', async () => {
    const { result, ws } = await seatedInR1WithLinkToR2()
    ws.close()
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 2100))
    })
    const next = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]
    act(() => {
      next.open()
      next.receive('sessionReady', { playerId: 'alice', resumed: true, roomId: 'R1' })
    })
    expect(result.current.roomLink).toBeNull()
  })

  it('a room link goes once the table it stood for is left', async () => {
    const { result, ws } = await seatedInR1WithLinkToR2()
    act(() => ws.receive('chess', { update: { gameLeft: { gameId: 'C1' } } }))
    expect(result.current.roomLink).toBeNull()
  })

  it('a link the hub refuses once the resumed room is left lands in the plaza, joined once', async () => {
    const { result, ws, pathname } = await open({ permalinkRoomId: 'R2' }, '/games/room/R2', 'R1')
    act(() => ws.receive('roomState', roomState('R1')))
    expect(ws.lastSent()).toEqual({ event: 'leaveRoom', payload: {} })
    act(() => ws.receive('roomLeft', { roomId: 'R1' }))
    act(() => ws.receive('commandRejected', { reason: 'room not found' }))
    expect(result.current.notice).toBe('Room R2 is gone')
    expect(ws.sentFrames().filter(frame => frame.event === 'joinRoom')).toHaveLength(1)
    expect(pathname()).toBe('/games')
  })

  it('a notice fades after three seconds, and an empty room code is refused locally', async () => {
    vi.useFakeTimers()
    try {
      const hook = mount()
      let ws!: FakeWebSocket
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
        ws = FakeWebSocket.instances[0]
        ws.open()
        ws.receive('sessionReady', { playerId: 'alice', resumed: false })
      })
      act(() => hook.result.current.setRoomCode('   '))
      act(() => hook.result.current.joinRoom())
      expect(hook.result.current.notice).toBe('Enter a room code')
      expect(ws.sentFrames().some(frame => frame.event === 'joinRoom')).toBe(false)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2999)
      })
      expect(hook.result.current.notice).toBe('Enter a room code')
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })
      expect(hook.result.current.notice).toBe('')
      // Codes are minted upper-case; a friend's reading of one is not.
      act(() => hook.result.current.setRoomCode(' r1 '))
      act(() => hook.result.current.joinRoom())
      expect(ws.lastSent()).toEqual({ event: 'joinRoom', payload: { roomId: 'R1' } })
    } finally {
      vi.useRealTimers()
    }
  })

  it('a refused stream is lost only until the next dial gets in', async () => {
    vi.useFakeTimers()
    try {
      const { result } = mount()
      let ws!: FakeWebSocket
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
        ws = FakeWebSocket.instances[0]
        ws.open()
        ws.receive('sessionReady', { playerId: 'alice', resumed: false })
      })
      act(() => ws.receiveRaw({ exception: 'Unauthenticated', payload: { message: 'ticket expired or already spent' } }))
      expect(result.current.lost).toBe('ticket expired or already spent')
      act(() => ws.close())
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000)
      })
      const next = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]
      act(() => {
        next.open()
        next.receive('sessionReady', { playerId: 'alice', resumed: true })
      })
      expect(result.current.lost).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  // Another window took the seat (close code 4001): this one stops instead
  // of taking it back, and plays here again only when asked.
  it('a superseded stream says so, stays down, and plays here on request', async () => {
    vi.useFakeTimers()
    try {
      const { result } = mount()
      let ws!: FakeWebSocket
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
        ws = FakeWebSocket.instances[0]
        ws.open()
        ws.receive('sessionReady', { playerId: 'alice', resumed: false })
      })
      expect(result.current.superseded).toBe(false)
      // A refusal just before the takeover: one banner, the takeover's.
      act(() => ws.receiveRaw({ exception: 'Unauthorized', payload: { message: 'refused' } }))
      expect(result.current.lost).toBe('refused')
      act(() => ws.close(4001))
      expect(result.current.superseded).toBe(true)
      expect(result.current.lost).toBeNull()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000)
      })
      expect(FakeWebSocket.instances).toHaveLength(1)

      await act(async () => {
        result.current.playHere()
        await vi.advanceTimersByTimeAsync(0)
      })
      // Asked to play here: the banner goes; a failure says lost instead.
      expect(result.current.superseded).toBe(false)
      const next = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]
      expect(FakeWebSocket.instances).toHaveLength(2)
      act(() => {
        next.open()
        next.receive('sessionReady', { playerId: 'alice', resumed: true })
      })
      expect(result.current.superseded).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  // The seat's old session is still letting go: not a loss, and the next
  // dial asks for the same player back.
  it('a SeatConflict is not lost, and the next dial resumes the same player', async () => {
    vi.useFakeTimers()
    try {
      const { result } = mount()
      let ws!: FakeWebSocket
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
        ws = FakeWebSocket.instances[0]
        ws.open()
      })
      act(() => ws.receiveRaw({ exception: 'SeatConflict', payload: { message: 'player already has a live connection' } }))
      act(() => ws.close())
      expect(result.current.lost).toBeNull()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000)
      })
      const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>
      const redial = fetchMock.mock.calls[fetchMock.mock.calls.length - 1][1]
      expect(JSON.parse(redial.body)).toEqual({ resumeToken: 'rt-456' })
    } finally {
      vi.useRealTimers()
    }
  })

  describe('voice', () => {
    const STUN = [{ urls: ['stun:stun.example:3478'] }]
    const voiceFrames = (ws: FakeWebSocket) => ws.sentFrames().filter(frame => frame.event === 'voice')

    // alice in room R1, in its voice with bob.
    const inVoice = async () => {
      const voiceDevice = new FakeVoiceDevice()
      const hook = await open({ voiceDevice }, '/games', 'R1')
      act(() => hook.ws.receive('roomState', roomState('R1')))
      await act(async () => {
        await hook.result.current.voice.join()
      })
      act(() =>
        hook.ws.receive('voice', { update: { roster: { epoch: 2, members: [{ playerId: 'bob', epoch: 1 }], iceServers: STUN } } })
      )
      await act(flushAsync)
      return { ...hook, voiceDevice }
    }

    it('joins over the stream, and the roster brings the peers', async () => {
      const { result, ws, voiceDevice } = await inVoice()
      expect(voiceFrames(ws)[0]).toEqual({ event: 'voice', payload: { action: { join: {} } } })
      expect(voiceFrames(ws)[1].payload).toMatchObject({ action: { signal: { to: 'bob', toEpoch: 1 } } })
      expect(result.current.voice.view()).toMatchObject({ status: 'on', members: ['bob'] })
      expect(voiceDevice.peers.get('bob')?.config).toEqual({ iceServers: STUN })
    })

    it('leaving the room leaves voice with it', async () => {
      const { result, ws, voiceDevice } = await inVoice()
      act(() => ws.receive('roomLeft', { roomId: 'R1' }))
      expect(result.current.voice.view().status).toBe('off')
      expect(voiceDevice.peers.get('bob')?.closed).toBe(true)
      expect(voiceDevice.mic?.stopped).toBe(true)
    })

    it('a dropped socket leaves nothing live', async () => {
      const { result, ws, voiceDevice } = await inVoice()
      act(() => ws.close())
      expect(result.current.voice.view().status).toBe('off')
      expect(voiceDevice.peers.get('bob')?.closed).toBe(true)
    })

    it('a refused join (voice full) turns voice back off, and says why', async () => {
      const voiceDevice = new FakeVoiceDevice()
      const { result, ws } = await open({ voiceDevice }, '/games', 'R1')
      act(() => ws.receive('roomState', roomState('R1')))
      await act(async () => {
        await result.current.voice.join()
      })
      act(() => ws.receive('commandRejected', { reason: 'voice is full' }))
      expect(result.current.voice.view().status).toBe('off')
      expect(voiceDevice.mic?.stopped).toBe(true)
      expect(result.current.notice).toBe('voice is full')
    })
  })

  it('unmounting closes the socket', async () => {
    const { unmount, ws } = await open()
    unmount()
    expect(ws.readyState).toBe(3)
    await flushAsync()
    expect(FakeWebSocket.instances).toHaveLength(1)
  })

  it('a dropped socket empties the world until the reconnect joins again', async () => {
    const { result, ws, gameState } = await open()
    act(() => ws.receive('lobby', { update: { playerJoined: { player: { playerId: 'bob', position: [1, 0, 1], color: [1, 1, 1], shape: 1 } } } }))
    act(() => ws.close())
    expect(result.current.world.isConnected).toBe(false)
    expect(gameState.players.has('bob')).toBe(false)
  })

  describe('display names', () => {
    const setNames = (ws: FakeWebSocket) => ws.sentFrames().filter(frame => frame.event === 'setName').map(frame => frame.payload)

    it('sends the name this device keeps once the session is ready, and none when it keeps none', async () => {
      localStorage.setItem(DISPLAY_NAME_KEY, 'Ann')
      const { ws } = await open()
      expect(setNames(ws)).toEqual([{ name: 'Ann' }])
      localStorage.clear()
      const fresh = await open()
      expect(setNames(fresh.ws)).toEqual([])
    })

    it('keeps a name set here on this device and sends it trimmed; an empty one clears it', async () => {
      const { result, ws } = await open()
      act(() => result.current.setDisplayName('  Ann  '))
      expect(result.current.displayName).toBe('Ann')
      expect(localStorage.getItem(DISPLAY_NAME_KEY)).toBe('Ann')
      act(() => result.current.setDisplayName(''))
      expect(localStorage.getItem(DISPLAY_NAME_KEY)).toBeNull()
      expect(setNames(ws)).toEqual([{ name: 'Ann' }, { name: '' }])
    })

    it('names a room member by the name the room lists, and anyone else by their id', async () => {
      const { result, ws } = await open()
      act(() =>
        ws.receive('roomState', {
          ...roomState('R1'),
          players: [
            { playerId: 'alice', name: 'Ann', connected: true, gamesPlayed: 0, gamesWon: 0, totalScore: 0 },
            { playerId: 'bob', connected: true, gamesPlayed: 0, gamesWon: 0, totalScore: 0 }
          ]
        })
      )
      expect(result.current.nameOf('alice')).toBe('Ann')
      expect(result.current.nameOf('bob')).toBe('bob')
      expect(result.current.nameOf('microgpt')).toBe('microgpt')
    })
  })
})
