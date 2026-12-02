import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useEffect, useImperativeHandle, type ComponentProps } from 'react'
import type RoomChat from '../RoomChat'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { UseLobby } from '@/hooks/useLobby'
import { fakeVoiceMesh } from '@/test/fakeVoice'
import type { CastleView } from '@/apps/castle/wire'
import type { RummyView } from '@/apps/rummy/wire'
import type { ChessReview, ChessView } from '@/apps/chess/wire'
import type { PongView } from '@/apps/pong/wire'
import type { GoView } from '@/apps/go/wire'
import type { SpadesView } from '@/apps/spades/wire'
import type { WordchainView } from '@/apps/wordchains/wire'
import type { GameState } from '@/types/golf'
import { SLASH_COMMANDS, type SlashCommand } from '@/types/roomChat'
import type { CommandRegistry } from '@/utils/commandRegistry'
import { COMMAND_HOTKEY } from '@/utils/hotkeys'

// The panel's folding: open beside the world, away while a table is up,
// back when the table goes, and always a toggle away.

const state = {
  playerId: 'alice',
  connected: true,
  lost: null,
  superseded: false,
  playHere: vi.fn(),
  roomLink: null as { roomId: string; gameId: string | null } | null,
  followRoomLink: vi.fn(),
  stayInRoom: vi.fn(),
  room: null,
  chat: { messages: [], replayUpTo: 0, rejection: null },
  notice: '',
  roomCode: '',
  setRoomCode: vi.fn(),
  createRoom: vi.fn(),
  joinRoom: vi.fn(),
  leaveRoom: vi.fn(),
  sendChat: vi.fn(),
  displayName: '',
  setDisplayName: vi.fn(),
  nameOf: (id: string) => id,
  reconnect: vi.fn(),
  world: {},
  voice: fakeVoiceMesh(),
  castle: { view: null as CastleView | null, ended: null, selected: [] },
  golf: { view: null as GameState | null, ended: null, peekCountdown: null },
  rummy: { view: null as RummyView | null, ended: null, selected: [] },
  chess: { view: null as ChessView | null, opening: false, history: null, review: null as ChessReview | null, closeReview: vi.fn(), loadHistory: vi.fn(), roundRobins: [], loadRoundRobins: vi.fn() },
  pong: { view: null as PongView | null, opening: false, roundRobins: [], loadRoundRobins: vi.fn(), latestFrame: () => null },
  spades: { view: null as SpadesView | null, opening: false },
  go: { view: null as GoView | null, opening: false, history: null, loadHistory: vi.fn() },
  wordchain: {
    view: null as WordchainView | null, opening: false, sending: false, refusals: 0,
    startTable: vi.fn(), leaveTable: vi.fn(), playAgain: vi.fn(),
    play: vi.fn(), retract: vi.fn(), seek: vi.fn()
  }
} as unknown as UseLobby

vi.mock('@/hooks/useLobby', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/useLobby')>()),
  useLobby: () => state
}))
// The world publishes into the registry it is handed, as the real one does.
const wearCube = vi.fn()
vi.mock('@/apps/thoughts/components/ThoughtsGame', () => ({
  default: function World({ commands, onTripleTap }: { commands: CommandRegistry; onTripleTap: () => void }) {
    useEffect(() => {
      commands.publish('world', [{ id: 'cube', label: 'Avatar: Cube', run: wearCube }])
      return () => commands.withdraw('world')
    }, [commands])
    return (
      <div>
        world
        <button type="button" onClick={onTripleTap}>
          triple-tap the world
        </button>
      </div>
    )
  }
}))
vi.mock('@/apps/castle/components/CastleTable', () => ({ default: () => <div>table</div> }))
vi.mock('@/apps/chess/components/ChessTable', () => ({ default: () => <div>chess table</div> }))
vi.mock('@/apps/pong/components/PongTable', () => ({ default: () => <div>pong table</div> }))
vi.mock('@/apps/spades/components/SpadesTable', () => ({ default: () => <div>spades table</div> }))
vi.mock('@/apps/go/components/GoTable', () => ({ default: () => <div>go table</div> }))
vi.mock('@/apps/chess/components/GameReview', () => ({
  default: ({ review, onClose }: { review: ChessReview; onClose: () => void }) => (
    <button type="button" onClick={onClose}>
      review of {review.summary.gameId}
    </button>
  )
}))
vi.mock('@/apps/rummy/components/RummyTable', () => ({
  default: ({ away }: { away?: string[] }) => <div>rummy table{away !== undefined && away.length > 0 ? `, away: ${away.join(' ')}` : ''}</div>
}))
const openChat = vi.fn()
const askBot = vi.fn()
let chatCommands: SlashCommand[] | undefined
vi.mock('../RoomChat', () => ({
  default: function Chat({ ref, slashCommands }: Pick<ComponentProps<typeof RoomChat>, 'ref' | 'slashCommands'>) {
    useImperativeHandle(ref, () => ({ open: openChat, askBot }))
    chatCommands = slashCommands
    return <div>chat</div>
  }
}))
vi.mock('@/apps/golf/components/GolfTable', () => ({
  default: ({ shareUrl }: { shareUrl: string | null }) => <div>golf table {shareUrl}</div>
}))

import { QUICK_ROOM_ID } from '@/apps/wordchains/wire'
import LobbyGame from '../LobbyGame'

const view = { gameId: 'G1', phase: 'waiting', players: [], drawPileCount: 0, pileCount: 0, run: [], finished: [] } as unknown as CastleView
const golfView = { id: 'G2', gamePhase: 'waiting', players: [] } as unknown as GameState
const raceView = (over: Partial<WordchainView> = {}): WordchainView => ({
  gameId: 'W1', phase: 'racing', start: 'cold', target: 'warm', par: 5,
  runners: [
    { playerId: 'alice', words: 0, left: false, ladder: [], wins: 0 },
    { playerId: 'bob', words: 0, left: false, wins: 0 }
  ],
  racesPlayed: 0, practice: false, ...over
})

describe('LobbyGame', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  beforeEach(() => {
    cleanup()
    chatCommands = undefined
    state.castle.view = null
    state.wordchain.view = null
    state.golf.view = null
    state.chess.view = null
    state.pong.view = null
    state.spades.view = null
    state.go.view = null
    state.lost = null
    state.superseded = false
    state.roomLink = null
    state.connected = true
    state.room = null
    state.chess.history = null
    state.go.history = null
    localStorage.clear()
    vi.clearAllMocks()
  })

  // An overlay covers the world: one per table up, none without.
  it('lays an overlay over the world only for a table that is up', () => {
    const overlays = () => document.querySelectorAll('[class*="tableOverlay"]').length
    const { rerender } = render(<LobbyGame />)
    expect(overlays()).toBe(0)
    state.castle.view = view
    rerender(<LobbyGame />)
    expect(overlays()).toBe(1)
  })

  it('folds the panel while a table is up and unfolds it when the table goes', () => {
    const { rerender } = render(<LobbyGame />)
    expect(screen.getByRole('complementary', { name: 'lobby' })).toBeTruthy()

    state.castle.view = view
    rerender(<LobbyGame />)
    expect(screen.getByText('table')).toBeTruthy()
    expect(screen.queryByRole('complementary', { name: 'lobby' })).toBeNull()

    state.castle.view = null
    rerender(<LobbyGame />)
    expect(screen.queryByText('table')).toBeNull()
    expect(screen.getByRole('complementary', { name: 'lobby' })).toBeTruthy()

    // Over a table it is still a toggle away.
    state.castle.view = view
    rerender(<LobbyGame />)
    expect(screen.queryByRole('complementary', { name: 'lobby' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Lobby' }))
    expect(screen.getByRole('complementary', { name: 'lobby' })).toBeTruthy()
  })

  it('chat is up whenever the session is in a room, before anyone has spoken', () => {
    const { rerender } = render(<LobbyGame />)
    expect(screen.queryByText('chat')).toBeNull()
    state.room = { roomId: 'R1', players: [], games: [] }
    rerender(<LobbyGame />)
    expect(screen.getByText('chat')).toBeTruthy()
    state.room = null
    rerender(<LobbyGame />)
    expect(screen.queryByText('chat')).toBeNull()
  })

  // `/name` in chat sets the same name the panel's form does.
  it("chat offers the hub's commands and /name, which sets the display name", () => {
    state.room = { roomId: 'R1', players: [], games: [] }
    render(<LobbyGame />)
    expect(screen.getByText('chat')).toBeTruthy()
    expect(chatCommands?.map(spec => spec.name)).toEqual([...SLASH_COMMANDS.map(spec => spec.name), 'name'])
    act(() => chatCommands?.find(spec => spec.name === 'name')?.run?.('Ann'))
    expect(state.setDisplayName).toHaveBeenCalledWith('Ann')
    // Chat shows nothing for it, so the lobby's status line confirms.
    expect(screen.getByText('Name set to Ann').getAttribute('role')).toBe('status')
  })

  // The quick race's pool has no chat (MoonBase#1736): the hub refuses it.
  it('chat stays down in the quick race pool', () => {
    state.room = { roomId: QUICK_ROOM_ID, players: [], games: [] }
    render(<LobbyGame />)
    expect(screen.queryByText('chat')).toBeNull()
  })

  it('a lost hub leaves the world up and says so', () => {
    state.lost = 'Lost connection to the games hub'
    render(<LobbyGame />)
    expect(screen.getByText('Lost connection to the games hub')).toBeTruthy()
    expect(screen.getByText('world')).toBeTruthy()
    // The stream gave up (a restart outlasting its tries): one click dials again.
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
    expect(state.playHere).toHaveBeenCalledTimes(1)
  })

  // A duplicated tab took the seat: this one says so and offers it back.
  it('a superseded seat says where it went and plays here on request', () => {
    state.superseded = true
    render(<LobbyGame />)
    expect(screen.getByText('Playing in another window')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Play here' }))
    expect(state.playHere).toHaveBeenCalledTimes(1)
  })

  // A link to another room, opened while seated: one click follows it
  // from a table not yet in play.
  const seatedIn = (status: string) => ({
    roomId: 'R1',
    players: [{ playerId: 'alice', connected: true, gamesPlayed: 0, gamesWon: 0, totalScore: 0, table: { game: 'chess', gameId: 'C1' } }],
    games: [{ gameId: 'C1', game: 'chess', status, playerCount: 2 }]
  })

  it('a room link while seated offers to follow it or stay', () => {
    state.roomLink = { roomId: 'R2', gameId: null }
    state.room = seatedIn('waiting') as never
    render(<LobbyGame />)
    expect(screen.getByText(/You are at a table in room R1\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Go to room R2' }))
    expect(state.followRoomLink).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Stay' }))
    expect(state.stayInRoom).toHaveBeenCalledTimes(1)
  })

  // Leaving a game in play forfeits it, so that asks first, as Resign does.
  it('a room link from a game in play asks before forfeiting it', () => {
    state.roomLink = { roomId: 'R2', gameId: null }
    state.room = seatedIn('playing') as never
    render(<LobbyGame />)
    expect(screen.getByText(/You are in a game in room R1\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Go to room R2' }))
    expect(state.followRoomLink).not.toHaveBeenCalled()
    const confirm = screen.getByRole('button', { name: 'Forfeit and go to room R2' })
    expect(document.activeElement).toBe(confirm)
    fireEvent.click(confirm)
    expect(state.followRoomLink).toHaveBeenCalledTimes(1)
  })

  it('a room link waits out a lost connection', () => {
    state.roomLink = { roomId: 'R2', gameId: null }
    state.room = seatedIn('waiting') as never
    state.connected = false
    render(<LobbyGame />)
    expect(screen.queryByRole('button', { name: 'Go to room R2' })).toBeNull()
  })

  it('a golf table is a table too: over the world, the panel folded', () => {
    const { rerender } = render(<LobbyGame />)
    state.golf.view = golfView
    state.room = { roomId: 'R1', players: [], games: [] }
    rerender(<LobbyGame />)
    expect(screen.getByText(`golf table ${window.location.origin}/games/room/R1/table/G2`)).toBeTruthy()
    expect(screen.queryByText('table')).toBeNull()
    expect(screen.queryByRole('complementary', { name: 'lobby' })).toBeNull()
    state.golf.view = null
    state.room = null
    rerender(<LobbyGame />)
    expect(screen.queryByText(/golf table/)).toBeNull()
    expect(screen.getByRole('complementary', { name: 'lobby' })).toBeTruthy()
  })

  it('a rummy table is a table too: over the world, the panel folded', () => {
    const { rerender } = render(<LobbyGame />)
    state.rummy.view = { gameId: 'M1' } as RummyView
    rerender(<LobbyGame />)
    expect(screen.getByText('rummy table')).toBeTruthy()
    expect(screen.queryByRole('complementary', { name: 'lobby' })).toBeNull()
    state.rummy.view = null
    rerender(<LobbyGame />)
    expect(screen.queryByText('rummy table')).toBeNull()
    expect(screen.getByRole('complementary', { name: 'lobby' })).toBeTruthy()
  })

  describe('focus mode', () => {
    it('focuses chess, exits with Escape, and restores scrolling on leaving', () => {
      state.chess.view = { gameId: 'C1', phase: 'playing' } as ChessView
      const { rerender } = render(<LobbyGame />)
      fireEvent.click(screen.getByRole('button', { name: 'Focus game' }))
      expect(screen.getByRole('button', { name: 'Exit focus' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.queryByRole('button', { name: 'Lobby' })).toBeNull()
      expect(document.body.style.overflow).toBe('hidden')
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(screen.getByRole('button', { name: 'Focus game' })).toBeInTheDocument()
      expect(document.body.style.overflow).toBe('')
      fireEvent.click(screen.getByRole('button', { name: 'Focus game' }))
      state.chess.view = null
      rerender(<LobbyGame />)
      expect(document.body.style.overflow).toBe('')
      expect(screen.queryByRole('button', { name: 'Exit focus' })).toBeNull()
    })

    // Focus mode locks body scroll and shrinks the foot for play; the
    // ending's chrome needs that space back. Leaving focus when the game
    // ends keeps iOS from pinching the visual viewport into a stuck zoom.
    it('leaves chess focus when the game ends, and restores scrolling', () => {
      state.chess.view = { gameId: 'C1', phase: 'playing' } as ChessView
      const { rerender, container } = render(<LobbyGame />)
      fireEvent.click(screen.getByRole('button', { name: 'Focus game' }))
      expect(screen.getByRole('button', { name: 'Exit focus' })).toHaveAttribute('aria-pressed', 'true')
      expect(document.body.style.overflow).toBe('hidden')
      expect(container.querySelector('[data-table-focus="chess"]')).toBeTruthy()
      state.chess.view = { gameId: 'C1', phase: 'ended' } as ChessView
      rerender(<LobbyGame />)
      // Same render as the ending: no focus overlay, or the first paint would
      // still be the cropped focus+ended layout from the report.
      expect(container.querySelector('[data-table-focus]')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Exit focus' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Focus game' })).toBeNull()
      expect(document.body.style.overflow).toBe('')
    })

    // A word chains race takes focus as a chess game does: the world, the
    // panel and chat give way while it runs, and Escape gives them back.
    it('focuses a word chains race, exits with Escape, and restores scrolling', () => {
      state.wordchain.view = raceView()
      const { container } = render(<LobbyGame />)
      fireEvent.click(screen.getByRole('button', { name: 'Focus game' }))
      expect(screen.getByRole('button', { name: 'Exit focus' })).toHaveAttribute('aria-pressed', 'true')
      expect(container.querySelector('[data-table-focus="wordchain"]')).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Lobby' })).toBeNull()
      expect(document.body.style.overflow).toBe('hidden')
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(screen.getByRole('button', { name: 'Focus game' })).toBeInTheDocument()
      expect(container.querySelector('[data-table-focus]')).toBeNull()
      expect(document.body.style.overflow).toBe('')
    })

    it('closes a definition before leaving race focus on the next Escape', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false }) as Response))
      state.wordchain.view = raceView()
      const { container } = render(<LobbyGame />)
      fireEvent.click(screen.getByRole('button', { name: 'Focus game' }))
      const word = screen.getByRole('button', { name: 'Define warm' })
      fireEvent.click(word)
      expect(await screen.findByText('Could not find definition for "warm"')).toBeInTheDocument()
      fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'Escape' })
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(word).toHaveFocus()
      expect(container.querySelector('[data-table-focus="wordchain"]')).toBeInTheDocument()
      expect(document.body.style.overflow).toBe('hidden')
      fireEvent.keyDown(word, { key: 'Escape' })
      expect(container.querySelector('[data-table-focus]')).toBeNull()
      expect(document.body.style.overflow).toBe('')
    })

    it('offers focus after a seek matches and keeps it through the countdown', () => {
      vi.useFakeTimers()
      vi.setSystemTime(1_000_000)
      state.wordchain.view = raceView({
        phase: 'waiting', start: undefined, target: undefined, par: undefined,
        runners: [{ playerId: 'alice', words: 0, left: false, wins: 0 }],
        seek: { deadlineMs: Date.now() + 90_000, expired: false }
      })
      const { rerender, container } = render(<LobbyGame />)
      expect(screen.getByText('Looking for a player…')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Focus game' })).toBeNull()
      state.wordchain.view = raceView({ startedAtMs: Date.now() + 3_000, deadlineMs: Date.now() + 183_000 })
      rerender(<LobbyGame />)
      expect(screen.getByText('Starting in 3')).toBeInTheDocument()
      expect(screen.queryByRole('textbox', { name: 'next word' })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Focus game' }))
      expect(container.querySelector('[data-table-focus="wordchain"]')).toBeInTheDocument()
      act(() => vi.advanceTimersByTime(3_000))
      expect(screen.queryByText(/Starting in/)).toBeNull()
      expect(screen.getByRole('textbox', { name: 'next word' })).toHaveFocus()
      expect(container.querySelector('[data-table-focus="wordchain"]')).toBeInTheDocument()
      expect(document.body.style.overflow).toBe('hidden')
    })

    // Between races the result, the shortest ladder and Next race need the
    // room back, as a chess ending does.
    it('leaves word chains focus when the race is over and asks again for the next race', () => {
      state.wordchain.view = raceView()
      const { rerender, container } = render(<LobbyGame />)
      fireEvent.click(screen.getByRole('button', { name: 'Focus game' }))
      state.wordchain.view = raceView({ phase: 'over' })
      rerender(<LobbyGame />)
      expect(container.querySelector('[data-table-focus]')).toBeNull()
      expect(screen.queryByRole('button', { name: /focus/i })).toBeNull()
      expect(document.body.style.overflow).toBe('')
      state.wordchain.view = raceView({ startedAtMs: Date.now() })
      rerender(<LobbyGame />)
      expect(container.querySelector('[data-table-focus]')).toBeNull()
      expect(screen.getByRole('button', { name: 'Focus game' })).toHaveAttribute('aria-pressed', 'false')
      expect(document.body.style.overflow).toBe('')
    })

    it('offers no word chains focus toggle while the table waits', () => {
      state.wordchain.view = raceView({ phase: 'waiting' })
      render(<LobbyGame />)
      expect(screen.queryByRole('button', { name: 'Focus game' })).toBeNull()
    })

    // Only the games focus was built for offer it.
    it('offers no focus toggle at a game without a focus mode', () => {
      state.castle.view = { gameId: 'G1', phase: 'playing' } as CastleView
      render(<LobbyGame />)
      expect(screen.queryByRole('button', { name: 'Focus game' })).toBeNull()
    })

    it('offers no chess focus toggle while the table is not in play', () => {
      state.chess.view = { gameId: 'C1', phase: 'waiting' } as ChessView
      render(<LobbyGame />)
      expect(screen.queryByRole('button', { name: 'Focus game' })).toBeNull()
      expect(document.body.style.overflow).toBe('')
    })

    // A chess review takes the screen over any table, a focused race's too.
    it('a chess review takes the screen from a focused race', () => {
      state.wordchain.view = raceView()
      const { rerender, container } = render(<LobbyGame />)
      fireEvent.click(screen.getByRole('button', { name: 'Focus game' }))
      try {
        state.chess.review = { summary: { gameId: 'K1' } } as ChessReview
        rerender(<LobbyGame />)
        expect(container.querySelector('[data-table-focus]')).toBeNull()
        expect(document.body.style.overflow).toBe('')
      } finally {
        state.chess.review = null
      }
    })
  })

  it('a chess table is a table too: over the world, the panel folded', () => {
    const { rerender } = render(<LobbyGame />)
    state.chess.view = { gameId: 'K1' } as ChessView
    rerender(<LobbyGame />)
    expect(screen.getByText('chess table')).toBeTruthy()
    expect(screen.queryByRole('complementary', { name: 'lobby' })).toBeNull()
    state.chess.view = null
    rerender(<LobbyGame />)
    expect(screen.queryByText('chess table')).toBeNull()
    expect(screen.getByRole('complementary', { name: 'lobby' })).toBeTruthy()
  })

  it('a pong table is a table too: over the world, the panel folded', () => {
    const { rerender } = render(<LobbyGame />)
    state.pong.view = { gameId: 'P1' } as PongView
    rerender(<LobbyGame />)
    expect(screen.getByText('pong table')).toBeTruthy()
    expect(screen.queryByRole('complementary', { name: 'lobby' })).toBeNull()
    state.pong.view = null
    rerender(<LobbyGame />)
    expect(screen.queryByText('pong table')).toBeNull()
    expect(screen.getByRole('complementary', { name: 'lobby' })).toBeTruthy()
  })

  it('a go table is a table too: over the world, the panel folded', () => {
    const { rerender } = render(<LobbyGame />)
    state.go.view = { gameId: 'W1' } as GoView
    rerender(<LobbyGame />)
    expect(screen.getByText('go table')).toBeTruthy()
    expect(screen.queryByRole('complementary', { name: 'lobby' })).toBeNull()
    state.go.view = null
    rerender(<LobbyGame />)
    expect(screen.queryByText('go table')).toBeNull()
    expect(screen.getByRole('complementary', { name: 'lobby' })).toBeTruthy()
  })

  it('a spades table is a table too: over the world, the panel folded', () => {
    const { rerender } = render(<LobbyGame />)
    state.spades.view = { gameId: 'S1' } as SpadesView
    rerender(<LobbyGame />)
    expect(screen.getByText('spades table')).toBeTruthy()
    expect(screen.queryByRole('complementary', { name: 'lobby' })).toBeNull()
    state.spades.view = null
    rerender(<LobbyGame />)
    expect(screen.queryByText('spades table')).toBeNull()
    expect(screen.getByRole('complementary', { name: 'lobby' })).toBeTruthy()
  })

  // Who the room shows gone is what lets a seat deal for an away dealer.
  // A review comes up over everything, the table it came from included,
  // and closing it goes back to what was under it (MoonBase#1637).
  it('puts a chess review over the table, and closes it', () => {
    state.chess.view = { gameId: 'K1' } as ChessView
    state.chess.review = { summary: { gameId: 'K1' } } as ChessReview
    try {
      render(<LobbyGame />)
      expect(screen.getByText('chess table')).toBeTruthy()
      const review = screen.getByRole('button', { name: 'review of K1' })
      expect(screen.getByText('chess table').compareDocumentPosition(review) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      fireEvent.click(review)
      expect(state.chess.closeReview).toHaveBeenCalledTimes(1)
    } finally {
      state.chess.view = null
      state.chess.review = null
    }
  })

  // A review takes the screen as a table does (MoonBase#1637): opened
  // from the panel's own list, it folds the panel it came from, and the
  // panel stays folded while the review is up, table or no table.
  it('a review folds the panel, and keeps it folded when the table under it goes', () => {
    const panel = () => screen.queryByRole('complementary', { name: 'lobby' })
    const { rerender } = render(<LobbyGame />)
    expect(panel()).toBeTruthy()
    state.chess.view = { gameId: 'K1' } as ChessView
    state.chess.review = { summary: { gameId: 'K1' } } as ChessReview
    try {
      rerender(<LobbyGame />)
      expect(panel()).toBeNull()
      state.chess.view = null
      rerender(<LobbyGame />)
      expect(panel()).toBeNull()
      expect(screen.getByRole('button', { name: 'review of K1' })).toBeTruthy()
      state.chess.review = null
      rerender(<LobbyGame />)
      expect(panel()).toBeTruthy()
    } finally {
      state.chess.view = null
      state.chess.review = null
    }
  })

  it('hands the rummy table the seats the room shows away', () => {
    state.room = {
      roomId: 'R1',
      games: [],
      players: [
        { playerId: 'alice', connected: true, gamesPlayed: 0, gamesWon: 0, totalScore: 0 },
        { playerId: 'bob', connected: false, gamesPlayed: 0, gamesWon: 0, totalScore: 0 }
      ]
    } as unknown as UseLobby['room']
    state.rummy.view = { gameId: 'M1' } as RummyView
    try {
      render(<LobbyGame />)
      expect(screen.getByText('rummy table, away: bob')).toBeTruthy()
    } finally {
      state.rummy.view = null
      state.room = null
    }
  })

  // Chess and go history are asked for on room arrival, so unpublished
  // rooms get published, and go's section knows whether to show, even
  // when the lobby panel stays folded.
  describe('history on room arrival', () => {
    it('asks while the panel is hidden, and not before a room is in hand', () => {
      const { rerender } = render(<LobbyGame />)
      fireEvent.click(screen.getByRole('button', { name: 'Hide lobby' }))
      expect(state.chess.loadHistory).not.toHaveBeenCalled()
      state.room = { roomId: 'ROOM01', players: [], games: [] } as unknown as UseLobby['room']
      rerender(<LobbyGame />)
      expect(state.chess.loadHistory).toHaveBeenCalledTimes(1)
      expect(state.go.loadHistory).toHaveBeenCalledTimes(1)
    })

    // Once answered, not again: each answer is a new list.
    it('asks once, and not while disconnected', () => {
      state.connected = false
      state.room = { roomId: 'ROOM01', players: [], games: [] } as unknown as UseLobby['room']
      const { rerender } = render(<LobbyGame />)
      expect(state.chess.loadHistory).not.toHaveBeenCalled()
      expect(state.go.loadHistory).not.toHaveBeenCalled()
      state.connected = true
      rerender(<LobbyGame />)
      state.chess.history = { published: true, games: [] } as unknown as UseLobby['chess']['history']
      state.go.history = []
      rerender(<LobbyGame />)
      expect(state.chess.loadHistory).toHaveBeenCalledTimes(1)
      expect(state.go.loadHistory).toHaveBeenCalledTimes(1)
    })

    // A go game's end shows in the room's tables, which every member
    // hears: the history is asked for again on each change to them.
    it('asks for go history again as the room\'s go tables change', () => {
      const withGo = (status: string) =>
        ({ roomId: 'ROOM01', players: [], games: [{ gameId: 'G9', game: 'go', status, playerCount: 2 }] }) as unknown as UseLobby['room']
      state.room = withGo('playing')
      state.go.history = []
      const { rerender } = render(<LobbyGame />)
      expect(state.go.loadHistory).not.toHaveBeenCalled()
      state.room = withGo('ended')
      rerender(<LobbyGame />)
      expect(state.go.loadHistory).toHaveBeenCalledTimes(1)
      state.go.history = []
      rerender(<LobbyGame />)
      expect(state.go.loadHistory).toHaveBeenCalledTimes(1)
      state.room = { roomId: 'ROOM01', players: [], games: [] } as unknown as UseLobby['room']
      rerender(<LobbyGame />)
      expect(state.go.loadHistory).toHaveBeenCalledTimes(2)
    })

    const goRoom = (roomId: string, status: string) =>
      ({ roomId, players: [], games: [{ gameId: 'G9', game: 'go', status, playerCount: 2 }] }) as unknown as UseLobby['room']

    // The room's first state is arrival, which asks once; its tables
    // changing after that asks again, answered or not.
    it('asks once arriving in a room with a go table, and again on a change before the answer', () => {
      const { rerender } = render(<LobbyGame />)
      state.room = goRoom('ROOM01', 'playing')
      rerender(<LobbyGame />)
      expect(state.go.loadHistory).toHaveBeenCalledTimes(1)
      state.room = goRoom('ROOM01', 'ended')
      rerender(<LobbyGame />)
      expect(state.go.loadHistory).toHaveBeenCalledTimes(2)
    })

    // Only the go tables count: a chess table opening asks nothing.
    it('does not ask again when only other games change', () => {
      state.room = goRoom('ROOM01', 'playing')
      state.go.history = []
      const { rerender } = render(<LobbyGame />)
      state.room = {
        roomId: 'ROOM01',
        players: [],
        games: [
          { gameId: 'G9', game: 'go', status: 'playing', playerCount: 2 },
          { gameId: 'C1', game: 'chess', status: 'waiting', playerCount: 1 }
        ]
      } as unknown as UseLobby['room']
      rerender(<LobbyGame />)
      expect(state.go.loadHistory).not.toHaveBeenCalled()
    })

    // Another room is arrival again, not a change.
    it('treats moving to another room as arriving', () => {
      state.room = goRoom('ROOM01', 'playing')
      state.go.history = []
      const { rerender } = render(<LobbyGame />)
      state.room = goRoom('ROOM02', 'ended')
      state.go.history = null
      rerender(<LobbyGame />)
      expect(state.go.loadHistory).toHaveBeenCalledTimes(1)
    })

    it('asks on a narrow screen where the panel starts folded', () => {
      const width = window.innerWidth
      window.innerWidth = 500
      try {
        state.room = { roomId: 'ROOM01', players: [], games: [] } as unknown as UseLobby['room']
        render(<LobbyGame />)
        expect(screen.queryByRole('complementary', { name: 'lobby' })).toBeNull()
        expect(state.chess.loadHistory).toHaveBeenCalledTimes(1)
        expect(state.go.loadHistory).toHaveBeenCalledTimes(1)
      } finally {
        window.innerWidth = width
      }
    })
  })

  // The bare world is the panel hidden on purpose, and on purpose means
  // it stays hidden.
  describe('a hidden panel', () => {
    const panel = () => screen.queryByRole('complementary', { name: 'lobby' })

    it('stays hidden on the next visit', () => {
      render(<LobbyGame />)
      fireEvent.click(screen.getByRole('button', { name: 'Hide lobby' }))
      cleanup()
      render(<LobbyGame />)
      expect(panel()).toBeNull()
    })

    it('comes back on the next visit once shown again', () => {
      render(<LobbyGame />)
      fireEvent.click(screen.getByRole('button', { name: 'Hide lobby' }))
      fireEvent.click(screen.getByRole('button', { name: 'Lobby' }))
      cleanup()
      render(<LobbyGame />)
      expect(panel()).toBeTruthy()
    })

    it('stays hidden when a table comes and goes', () => {
      const { rerender } = render(<LobbyGame />)
      fireEvent.click(screen.getByRole('button', { name: 'Hide lobby' }))
      state.castle.view = view
      rerender(<LobbyGame />)
      state.castle.view = null
      rerender(<LobbyGame />)
      expect(panel()).toBeNull()
    })

    it('a peek at the panel over a table is not kept', () => {
      const { rerender } = render(<LobbyGame />)
      state.castle.view = view
      rerender(<LobbyGame />)
      fireEvent.click(screen.getByRole('button', { name: 'Lobby' }))
      fireEvent.click(screen.getByRole('button', { name: 'Hide lobby' }))
      state.castle.view = null
      rerender(<LobbyGame />)
      expect(panel()).toBeTruthy()
      cleanup()
      render(<LobbyGame />)
      expect(panel()).toBeTruthy()
    })

    it('shown on a narrow screen, still starts folded there next time', () => {
      const width = window.innerWidth
      window.innerWidth = 500
      try {
        render(<LobbyGame />)
        expect(panel()).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Lobby' }))
        cleanup()
        render(<LobbyGame />)
        expect(panel()).toBeNull()
      } finally {
        window.innerWidth = width
      }
    })

    it('without storage, opens by width as before', () => {
      const getItem = vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
        throw new Error('blocked')
      })
      const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new Error('blocked')
      })
      try {
        render(<LobbyGame />)
        expect(panel()).toBeTruthy()
        fireEvent.click(screen.getByRole('button', { name: 'Hide lobby' }))
        expect(panel()).toBeNull()
      } finally {
        getItem.mockRestore()
        setItem.mockRestore()
      }
    })
  })

  describe('the command menu', () => {
    const openMenu = () => act(() => void fireEvent.keyDown(document, { key: COMMAND_HOTKEY }))
    const choose = (label: string) => fireEvent.click(screen.getByRole('option', { name: label }))

    it("lists the world's commands and the lobby's together, and runs either", () => {
      render(<LobbyGame />)
      openMenu()
      expect(screen.getByRole('option', { name: 'Avatar: Cube' })).toBeTruthy()
      choose('Create a room')
      expect(state.createRoom).toHaveBeenCalled()
      openMenu()
      choose('Avatar: Cube')
      expect(wearCube).toHaveBeenCalled()
    })

    it('a triple-tap on the world opens it, as Escape does', () => {
      render(<LobbyGame />)
      fireEvent.click(screen.getByRole('button', { name: 'triple-tap the world' }))
      expect(screen.getByRole('option', { name: 'Avatar: Cube' })).toBeTruthy()
    })

    it('join by code shows the panel and puts focus in its code field', () => {
      render(<LobbyGame />)
      fireEvent.click(screen.getByRole('button', { name: 'Hide lobby' }))
      openMenu()
      choose('Join a room by code')
      expect(screen.getByRole('complementary', { name: 'lobby' })).toBeTruthy()
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Room code' }))
    })

    it('open chat is there only in a room, and opens it', () => {
      const { rerender } = render(<LobbyGame />)
      openMenu()
      expect(screen.queryByRole('option', { name: 'Open chat' })).toBeNull()
      expect(screen.queryByRole('option', { name: 'Ask the bot' })).toBeNull()
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Command' }), { key: 'Escape' })
      state.room = { roomId: 'R1', players: [], games: [] }
      rerender(<LobbyGame />)
      openMenu()
      choose('Open chat')
      expect(openChat).toHaveBeenCalledTimes(1)
    })

    it("the panel's Chat button opens it", () => {
      state.room = { roomId: 'R1', players: [], games: [] }
      render(<LobbyGame />)
      fireEvent.click(screen.getByRole('button', { name: 'Chat' }))
      expect(openChat).toHaveBeenCalledTimes(1)
    })

    it('Ask the bot is only in a room, and seeds the composer', () => {
      const { rerender } = render(<LobbyGame />)
      openMenu()
      expect(screen.queryByRole('option', { name: 'Ask the bot' })).toBeNull()
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Command' }), { key: 'Escape' })
      state.room = { roomId: 'R1', players: [], games: [] }
      rerender(<LobbyGame />)
      openMenu()
      choose('Ask the bot')
      expect(askBot).toHaveBeenCalledTimes(1)
    })

    it('copying the room link says so in the status line', async () => {
      vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } })
      try {
        state.room = { roomId: 'R1', players: [], games: [] }
        render(<LobbyGame />)
        openMenu()
        await act(async () => choose('Copy room link'))
        expect(screen.getByText('Room link copied')).toBeTruthy()
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it('hiding the panel from the menu is the toggle, remembered the same way', () => {
      render(<LobbyGame />)
      openMenu()
      choose('Hide lobby panel')
      expect(screen.queryByRole('complementary', { name: 'lobby' })).toBeNull()
      cleanup()
      render(<LobbyGame />)
      expect(screen.queryByRole('complementary', { name: 'lobby' })).toBeNull()
      openMenu()
      expect(screen.getByRole('option', { name: 'Show lobby panel' })).toBeTruthy()
    })
  })
})
