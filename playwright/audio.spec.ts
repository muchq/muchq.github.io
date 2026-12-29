import { devices, expect, test, type Page } from '@playwright/test'

const serveReleases = (page: Page, after?: Promise<void>) =>
  page.route(/^https:\/\/api\.github\.com\/repos\/muchq\/MoonBase\/releases\?/, async route => {
    await after
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: ['installer_mac', 'moono', 'polymoon', 'billionaire', 'moonquake', 'trucks', 'quokka', 'squish'].map(id => ({
        tag_name: `${id}-v1.0.0`,
        prerelease: true,
        published_at: '2026-12-29T00:22:52Z',
        html_url: `https://github.com/muchq/MoonBase/releases/tag/${id}-v1.0.0`,
        assets: ['', '.sha256'].map(end => ({
          name: `${id}-1.0.0.${id === 'installer_mac' ? 'zip' : 'pkg'}${end}`,
          size: 6918676,
          browser_download_url: `https://github.com/dl/${id}${end}`,
        })),
      })),
    })
  })

const { defaultBrowserType: _, ...phone } = devices['iPhone 13']

for (const [name, use] of [['a phone', phone], ['a desktop', {}]] as const) {
  test.describe(`on ${name}`, () => {
    test.use(use)

    test('the address opens the catalog, which fits the screen and loads each picture', async ({ page }) => {
      await serveReleases(page)
      await page.goto('/audio')
      await expect(page.getByText('1.0.0 beta')).toHaveCount(8)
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
      await expect(button).toHaveAttribute('href', 'https://github.com/dl/installer_mac')
      await expect(button).toBeInViewport({ ratio: 1 })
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
      let arrive = () => {}
      const held = new Promise<void>(resolve => (arrive = resolve))
      await serveReleases(page, held)
      await page.goto('/audio')
      const heights = () => page.locator('main > *').evaluateAll(all => all.map(e => e.getBoundingClientRect().height))
      await expect(page.getByRole('article')).toHaveCount(7)
      await page.evaluate(() => document.fonts.ready)
      const before = await heights()
      arrive()
      await expect(page.getByText('1.0.0 beta')).toHaveCount(8)
      expect(await heights()).toEqual(before)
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
      await expect(trucks.getByText('1.0.0 beta')).toBeAttached()
      const nav = (await page.getByRole('navigation').boundingBox())!
      await expect.poll(async () => (await trucks.boundingBox())!.y).toBeGreaterThanOrEqual(nav.height - 2)
      expect((await trucks.boundingBox())!.y).toBeLessThan(nav.height + 80)
    })
  })
}
