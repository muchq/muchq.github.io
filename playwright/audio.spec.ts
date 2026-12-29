import { devices, expect, test, type Page } from '@playwright/test'

const serveReleases = (page: Page, after?: Promise<void>) =>
  page.route(/^https:\/\/api\.github\.com\/repos\/muchq\/MoonBase\/releases\?/, async route => {
    await after
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: ['installer_mac', 'moono', 'polymoon', 'billionaire', 'moonquake', 'trucks', 'quokka'].map(id => ({
        tag_name: `${id}-v1.0.0`,
        prerelease: true,
        published_at: '2026-12-29T00:22:52Z',
        html_url: `https://github.com/muchq/MoonBase/releases/tag/${id}-v1.0.0`,
        assets: (id === 'installer_mac' ? ['.zip'] : ['.pkg', '-linux-x86_64.tar.gz'])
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
    page.locator('main > *, main ul, main a[aria-label$=" source"]').evaluateAll(all =>
      all.map(e => {
        const { x, y, height } = e.getBoundingClientRect()
        return [x, y, height].map(Math.round)
      })
    )
  await expect(page.getByRole('article')).toHaveCount(6)
  await page.evaluate(() => document.fonts.ready)
  const before = await places()
  arrive()
  await expect(page.getByText('1.0.0 beta')).toHaveCount(13)
  expect(await places()).toEqual(before)
}

const { defaultBrowserType: _, ...phone } = devices['iPhone 13']

test('nothing moves on a small phone when the releases arrive', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await expectStill(page)
})

for (const [name, use] of [['a phone', phone], ['a desktop', {}]] as const) {
  test.describe(`on ${name}`, () => {
    test.use(use)

    test('the address opens the catalog, which fits the screen and loads each picture', async ({ page }) => {
      await serveReleases(page)
      await page.goto('/audio')
      await expect(page.getByText('1.0.0 beta')).toHaveCount(13)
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

    test('the installer can be downloaded without scrolling', async ({ page }) => {
      await serveReleases(page)
      await page.goto('/audio')
      const button = page.getByRole('link', { name: 'Download MuchQ Installer' })
      await expect(button).toHaveAttribute('href', 'https://github.com/dl/installer_mac.zip')
      await expect(button).toBeInViewport({ ratio: 1 })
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
