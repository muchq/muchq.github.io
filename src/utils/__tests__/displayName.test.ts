import { describe, it, expect, vi } from 'vitest'
import { DISPLAY_NAME_MAX_CHARS, displayNameCommand } from '../displayName'

// `/name` in room chat: the same name the panel's form sets, under the
// hub's limit (games_hub display_name.h), which counts code points.
describe('displayNameCommand', () => {
  it('runs with the name', () => {
    const set = vi.fn()
    displayNameCommand(set).run?.('Ann Lee')
    expect(set).toHaveBeenCalledWith('Ann Lee')
  })

  it('accepts a name up to the hub limit in code points', () => {
    const { accepts } = displayNameCommand(vi.fn())
    expect(accepts(' Ann Lee ')).toBe(true)
    expect(accepts('a'.repeat(DISPLAY_NAME_MAX_CHARS))).toBe(true)
    // 24 emoji are 48 UTF-16 units: still 24 characters to the hub.
    expect(accepts('🎲'.repeat(DISPLAY_NAME_MAX_CHARS))).toBe(true)
  })

  it('refuses an empty name and one past the limit', () => {
    const { accepts } = displayNameCommand(vi.fn())
    expect(accepts('')).toBe(false)
    expect(accepts('   ')).toBe(false)
    expect(accepts('a'.repeat(DISPLAY_NAME_MAX_CHARS + 1))).toBe(false)
    expect(accepts('🎲'.repeat(DISPLAY_NAME_MAX_CHARS + 1))).toBe(false)
  })

  // The hub's other refusals (NormalizeDisplayName): a name held here
  // would be stored, then refused again on every session.
  it('refuses control characters and the bots\' names, as the hub does', () => {
    const { accepts } = displayNameCommand(vi.fn())
    for (const name of ['Ann\nLee', 'Ann\tLee', 'Ann\u0085', 'Ann\u007f', 'microgpt', 'MithRil', ' microgpt ']) {
      expect(accepts(name), JSON.stringify(name)).toBe(false)
    }
    expect(accepts('microgpt2')).toBe(true)
    expect(accepts('Ann\u00a0Lee')).toBe(true)
  })
})
