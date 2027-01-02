import { devices, expect, test, type Page } from '@playwright/test'

const serveReleases = (page: Page, after?: Promise<void>) =>
  page.route(/^https:\/\/api\.github\.com\/repos\/muchq\/MoonBase\/releases\?/, async route => {
    await after
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: ['installer_mac', 'offline', 'moono', 'polymoon', 'billionaire', 'moonquake', 'trucks', 'magpie', 'quokka', 'squish', 'panini', 'toasty', 'hopscotch', 'belfry', 'multienvelope', 'studio'].map(id => ({
        tag_name: `${id}-v1.0.0`,
        prerelease: true,
        published_at: '2026-12-29T00:22:52Z',
        html_url: `https://github.com/muchq/MoonBase/releases/tag/${id}-v1.0.0`,
        assets: (id === 'installer_mac' ? ['.zip', '.dmg'] : ['-app-linux-x86_64.tar.gz', '-app.zip', '.pkg', '-linux-x86_64.tar.gz'])
          .flatMap(file => [file, `${file}.sha256`])
          .map(end => ({
            name: `${id}-1.0.0${end}`,
            size: 6918676,
            browser_download_url: `https://github.com/dl/${id}${end}`,
          })),
      })),
    })
  })

const expectStill = async (page: Page) => {
  let arrive = () => {}
  const held = new Promise<void>(resolve => (arrive = resolve))
  await serveReleases(page, held)
  await page.goto('/audio')
  const places = () =>
    page.locator('main > *, main article, main ul, main a[aria-label$=" source"]').evaluateAll(all =>
      all.map(e => {
        const { x, y, height } = e.getBoundingClientRect()
        return [x, y, height].map(Math.round)
      })
    )
  await expect(page.getByRole('article')).toHaveCount(14)
  await page.evaluate(() => document.fonts.ready)
  const before = await places()
  arrive()
  await expect(page.getByText('1.0.0 beta')).toHaveCount(35)
  await expect(page.getByText('6.9 MB or 6.9 MB')).toHaveCount(1)
  expect(await places()).toEqual(before)
}

const { defaultBrowserType: _, ...phone } = devices['iPhone 13']

test('a group stands above its plug-ins on a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await serveReleases(page)
  await page.goto('/audio')
  const size = (name: string) =>
    page.getByRole('heading', { name, exact: true }).evaluate(e => parseFloat(getComputedStyle(e).fontSize))
  expect(await size('Instruments')).toBeGreaterThan(await size('Moono'))
})

test('no link is left in the browser’s own dark blue', async ({ page }) => {
  await serveReleases(page)
  await page.goto('/audio')
  await expect(page.getByText('1.0.0 beta')).toHaveCount(35)
  const blue = await page
    .locator('main a')
    .evaluateAll(all => all.filter(a => getComputedStyle(a).color === 'rgb(0, 0, 238)').map(a => a.textContent))
  expect(blue).toEqual([])
})

test('nothing moves on a small phone when the releases arrive', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await expectStill(page)
})

test('every clip is a sound the browser can play', async ({ page }) => {
  await serveReleases(page)
  await page.goto('/audio')
  // By name, since a playing one is no longer a "Play" button.
  const names = await page.getByRole('button', { name: /^Play / }).evaluateAll(all => all.map(e => e.getAttribute('aria-label') ?? e.textContent!))
  expect(names).toHaveLength(45)
  for (const name of names) {
    const loaded = page.waitForResponse(/\.mp3/)
    await page.getByRole('button', { name, exact: true }).click()
    const sound = await (await loaded).body()
    const { start, seconds, peak } = await page.evaluate(async base64 => {
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
      const decoded = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(bytes.buffer)
      const left = decoded.getChannelData(0)
      const start = left.findIndex(v => Math.abs(v) > 0.01) / decoded.sampleRate
      return { start, seconds: decoded.duration, peak: decoded.getChannelData(0).reduce((a, b) => Math.max(a, Math.abs(b)), 0) }
    }, sound.toString('base64'))
    // Sound on the first sample can lose its attack as playback starts.
    expect(start, name).toBeGreaterThan(0.1)
    expect(start, name).toBeLessThan(0.3)
    expect(seconds, name).toBeGreaterThan(3)
    expect(seconds, name).toBeLessThan(10)
    expect(peak, name).toBeGreaterThan(0.1)
    expect(peak, name).toBeLessThan(1)
  }
})

test('each clip after a Before sounds different from it', async ({ page }) => {
  await serveReleases(page)
  await page.goto('/audio')
  const hear = async (name: string) => {
    const loaded = page.waitForResponse(/\.mp3/)
    await page.getByRole('button', { name, exact: true }).click()
    return (await (await loaded).body()).toString('base64')
  }
  const names = await page.getByRole('button', { name: /^Play / }).evaluateAll(all => all.map(e => e.getAttribute('aria-label') ?? ''))
  const befores = names.filter(name => name.endsWith(' Before'))
  expect(befores).toHaveLength(7)
  for (const name of befores) {
    const before = await hear(name)
    for (const other of names.filter(n => n !== name && n.startsWith(name.replace(/Before$/, '')))) {
      const alike = await page.evaluate(async clips => {
        const [a, b] = await Promise.all(
          clips.map(async base64 => {
            const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
            return (await new OfflineAudioContext(2, 1, 48000).decodeAudioData(bytes.buffer)).getChannelData(0)
          })
        )
        const product = (x: Float32Array, y: Float32Array) => x.reduce((sum, v, i) => sum + v * (y[i] ?? 0), 0)
        return product(a, b) / Math.sqrt(product(a, a) * product(b, b))
      }, [before, await hear(other)])
      // The same sound at any level is 1.
      expect(alike, other).toBeLessThan(0.995)
    }
  }
})

for (const width of [860, 1280]) {
  test(`the windows and their labels stay in sight at ${width}px, whichever is playing`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await serveReleases(page)
    await page.goto('/audio')
    const heading = page.getByRole('heading', { name: 'Audio plug-ins' })
    expect(await heading.evaluate(e => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).fontSize))).toBeLessThan(2)
    const windows = page.getByRole('group', { name: 'Hear a plug-in' }).getByRole('button')
    await expect(windows).toHaveCount(4)
    for (const window of await windows.all()) {
      await window.click()
      await expect(window).toHaveAttribute('data-on', 'true')
      expect(await window.evaluate(e => getComputedStyle(e).rotate)).toBe('0deg')
      // Each end of each label, just inside it.
      const covered = await windows.evaluateAll(all =>
        all.flatMap(button => {
          const { left, right, top, height } = button.querySelector('span')!.getBoundingClientRect()
          return [left + 8, right - 8].filter(x => !button.contains(document.elementFromPoint(x, top + height / 2))).map(() => button.textContent)
        })
      )
      expect(covered, (await window.textContent())!).toEqual([])
    }
  })
}

for (const [name, use] of [['a phone', phone], ['a desktop', {}]] as const) {
  test.describe(`on ${name}`, () => {
    test.use(use)

    test('the address opens the catalog, which fits the screen and loads each picture', async ({ page }) => {
      await serveReleases(page)
      await page.goto('/audio')
      await expect(page.getByText('1.0.0 beta')).toHaveCount(35)
      // index.css hides sideways overflow on html and body, so ask the content.
      expect(
        await page.evaluate(() =>
          [...document.querySelectorAll('main *')].filter(e => e.getBoundingClientRect().right > window.innerWidth + 0.5).length
        )
      ).toBe(0)
      for (const picture of await page.getByRole('article').getByRole('img').all()) {
        await picture.scrollIntoViewIfNeeded()
        await expect
          .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth / img.naturalHeight))
          .toBeCloseTo(await picture.evaluate((img: HTMLImageElement) => Number(img.getAttribute('width')) / Number(img.getAttribute('height'))), 2)
      }
    })

    test('a clip plays to its end, and nothing moves', async ({ page }) => {
      await serveReleases(page)
      await page.goto('/audio')
      const trucks = page.getByRole('article', { name: 'Trucks' })
      await trucks.scrollIntoViewIfNeeded()
      await page.evaluate(() => document.fonts.ready)
      const height = (await trucks.boundingBox())!.height
      const width = (await page.getByRole('button', { name: 'Play Trucks Trick Bag' }).boundingBox())!.width
      await page.getByRole('button', { name: 'Play Trucks Trick Bag' }).click()
      const stop = page.getByRole('button', { name: 'Stop Trucks Trick Bag' })
      await page.waitForTimeout(1000)
      await expect(stop).toBeVisible()
      expect((await stop.boundingBox())!.width).toBe(width)
      expect((await trucks.boundingBox())!.height).toBe(height)
      await expect(page.getByRole('button', { name: 'Play Trucks Trick Bag' })).toBeVisible({ timeout: 10_000 })
    })

    test('one clip gives way to another, which can be stopped', async ({ page }) => {
      await serveReleases(page)
      await page.goto('/audio')
      await page.getByRole('button', { name: 'Play Panini Before' }).click()
      await page.waitForTimeout(500)
      await page.getByRole('button', { name: 'Play Panini Smile' }).click()
      await page.waitForTimeout(500)
      await expect(page.getByRole('button', { name: 'Play Panini Before' })).toBeVisible()
      await page.getByRole('button', { name: 'Stop Panini Smile' }).click()
      await expect(page.getByRole('button', { name: /^Stop / })).toHaveCount(0)
    })

    test('the installer can be downloaded without scrolling', async ({ page }) => {
      await serveReleases(page)
      await page.goto('/audio')
      const button = page.getByRole('link', { name: 'Download MuchQ Installer' })
      await expect(button).toHaveAttribute('href', 'https://github.com/dl/installer_mac.dmg')
      await expect(button).toBeInViewport({ ratio: 1 })
    })

    test('a tune can be played without scrolling, and nothing moves', async ({ page }) => {
      await serveReleases(page)
      await page.goto('/audio')
      const play = page.getByRole('button', { name: 'Play some jungle' })
      await expect(play).toBeInViewport({ ratio: 1 })
      const installer = page.getByRole('link', { name: 'Download MuchQ Installer' })
      await page.evaluate(() => document.fonts.ready)
      const before = await installer.boundingBox()
      await play.click()
      await page.waitForTimeout(500)
      await expect(page.getByRole('button', { name: 'Stop the jungle' })).toBeVisible()
      expect(await installer.boundingBox()).toEqual(before)
    })

    test('the windows at the top show only where there is room beside the words', async ({ page }) => {
      await serveReleases(page)
      await page.goto('/audio')
      const windows = page.getByRole('group', { name: 'Hear a plug-in', includeHidden: true }).getByRole('button', { includeHidden: true })
      await expect(windows).toHaveCount(4)
      const words = (await page.getByRole('heading', { name: 'Audio plug-ins' }).boundingBox())!
      for (const window of await windows.all()) {
        if (name === 'a phone') {
          await expect(window).toBeHidden()
          expect(await window.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(false)
        } else {
          await expect(window).toBeInViewport({ ratio: 0.9 })
          expect((await window.boundingBox())!.x).toBeGreaterThan(words.x + words.width)
        }
      }
    })

    test('what each system needs is below the fold, after the plug-ins', async ({ page }) => {
      await serveReleases(page)
      await page.goto('/audio')
      const needs = page.getByRole('heading', { name: 'What you need' })
      const last = (await page.getByRole('article').last().boundingBox())!
      expect((await needs.boundingBox())!.y).toBeGreaterThanOrEqual(last.y + last.height)
      await expect(page.getByText(/macOS 26|Ubuntu 22/)).toHaveCount(2)
      for (const need of await page.getByText(/macOS 26|Ubuntu 22/).all()) await expect(need).not.toBeInViewport()
    })

    test('the nav leads there', async ({ page }) => {
      await serveReleases(page)
      await page.goto('/iili')
      if (name === 'a phone') await page.getByRole('button', { name: 'Toggle mobile menu' }).click()
      const group = page.getByText('Yep')
      await (name === 'a phone' ? group.click() : group.hover())
      await page.getByRole('link', { name: 'Beeps' }).click()
      await expect(page).toHaveURL(/\/audio$/)
      await expect(page.getByRole('heading', { name: 'Audio plug-ins' })).toBeVisible()
    })

    test('nothing moves when the releases arrive', async ({ page }) => {
      await expectStill(page)
    })

    test('the focus ring here leaves the nav its own', async ({ page }) => {
      await serveReleases(page)
      await page.goto('/audio')
      await page.keyboard.press('Tab')
      const logo = page.getByRole('link', { name: 'MuchQ : Audio' })
      await expect(logo).toBeFocused()
      expect(await logo.evaluate(e => getComputedStyle(e).outlineStyle)).toBe('auto')
    })

    test('the link for Linux lands on its instructions, clear of the nav', async ({ page }) => {
      await serveReleases(page)
      await page.goto('/audio')
      await page.getByRole('region', { name: 'MuchQ Installer' }).getByRole('link', { name: 'muchq-plugins' }).click()
      const heading = page.getByRole('heading', { name: 'Installing on Linux' })
      const nav = (await page.getByRole('navigation').boundingBox())!
      await expect.poll(async () => (await heading.boundingBox())!.y).toBeLessThan(nav.height + 80)
      expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(nav.height)
    })

    test('a link to one plug-in lands on it, clear of the nav', async ({ page }) => {
      await serveReleases(page)
      await page.goto('/audio#trucks')
      const trucks = page.getByRole('article', { name: 'Trucks' })
      await expect(trucks.getByText('1.0.0 beta').first()).toBeAttached()
      const nav = (await page.getByRole('navigation').boundingBox())!
      await expect.poll(async () => (await trucks.boundingBox())!.y).toBeGreaterThanOrEqual(nav.height - 2)
      expect((await trucks.boundingBox())!.y).toBeLessThan(nav.height + 80)
    })
  })
}
