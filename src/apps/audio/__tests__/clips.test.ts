import { readdirSync } from 'node:fs'
import { expect, it } from 'vitest'
import { PLUGINS, clipFile } from '../catalog'

it('has a file for each clip on the page, and no others', () => {
  const named = PLUGINS.flatMap(({ id, clips }) => clips.map(clip => clipFile(id, clip)))
  expect(readdirSync('src/apps/audio/clips').sort()).toEqual(named.sort())
})
