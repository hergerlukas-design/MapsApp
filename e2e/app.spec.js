import { expect, test as base } from '@playwright/test'
import { bearingAlong, pointAlong } from '../src/lib/geo.js'
import { parseRoute } from '../src/nav/route.js'
import { CENTER, POIS } from './mock/city.js'
import { directions } from './mock/directions.js'
import { installGps, installMapbox } from './mock/index.js'

const test = base.extend({
  /** Everything except the GPS position, which individual tests may want to leave out. */
  api: async ({ page }, provide) => {
    const problems = []
    page.on('pageerror', (e) => problems.push(e.message))
    const api = await installMapbox(page)
    await provide(api)
    expect(problems).toEqual([])
  },
  app: async ({ page, api }, provide) => {
    await installGps(page, { lng: CENTER[0], lat: CENTER[1] })
    await page.goto('./')
    await expect(page.getByRole('button', { name: 'Wohin?' })).toBeVisible()
    await provide(api)
  },
})

const byName = (name) => POIS.find((p) => p.name === name)
const planTo = async (page, query) => {
  await page.getByRole('button', { name: 'Wohin?' }).click()
  await page.getByRole('searchbox').fill(query)
  await page.locator('dialog li button').first().click()
  await expect(page.getByRole('radio', { name: /min/ }).first()).toBeVisible()
}
const start = (page) => page.getByRole('button', { name: 'Start', exact: true })
const routeTo = (...stops) =>
  parseRoute(directions([CENTER, ...stops], new URLSearchParams({ geometries: 'polyline6', language: 'de' })).routes[0])
const emit = (page, fix) => page.evaluate((f) => window.__gps.emit(f), fix)
const driveTo = async (page, route, from, to, step = 60) => {
  for (let a = from; a < to; a += step) {
    const [lng, lat] = pointAlong(route.coords, route.cum, a)
    await emit(page, { lng, lat, speed: 12, heading: bearingAlong(route.coords, route.cum, a) })
    await page.waitForTimeout(40)
  }
}

test('plans, drives and finishes, then does it again', async ({ page, app }) => {
  // The second round is the regression test: the original app could only ever show one route.
  for (const name of ['Fernsehturm', 'Hauptbahnhof']) {
    await emit(page, { lng: CENTER[0], lat: CENTER[1], speed: 0 })
    await planTo(page, name)
    const route = routeTo(byName(name).center)
    await start(page).click()
    await expect(page.locator('.banner')).toBeVisible()
    await expect(page.getByRole('button', { name: /Ankunft/ })).toContainText('km')
    await driveTo(page, route, 0, route.length)
    await driveTo(page, route, route.length - 5, route.length)
    await expect(page.getByRole('heading', { name: 'Destination reached' })).toBeVisible()
    await page.getByRole('button', { name: 'Fertig' }).click()
  }
  expect(app.directions).toHaveLength(2)
  await page.getByRole('button', { name: 'Einstellungen' }).click()
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveCount(2)
  expect(await page.evaluate(() => window.__gps.starts)).toBeLessThanOrEqual(2)
})

test('cancelling removes the route and a new one can be planned', async ({ page, app }) => {
  await planTo(page, 'Fernsehturm')
  await start(page).click()
  await page.getByRole('button', { name: 'Route beenden' }).click()
  await expect(page.locator('.banner')).toHaveCount(0)
  await planTo(page, 'Hauptbahnhof')
  await start(page).click()
  await expect(page.locator('.banner')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(app.directions.at(-1).coords).toHaveLength(2)
})

test('reroutes when the driver leaves the route', async ({ page, app }) => {
  await planTo(page, 'Hauptbahnhof')
  await start(page).click()
  await page.waitForTimeout(500)
  const planned = app.directions.length
  for (let i = 0; i < 4; i += 1) {
    await emit(page, { lng: CENTER[0] + 0.006 + i * 0.0002, lat: CENTER[1] - 0.004, speed: 12, heading: 90 })
  }
  await expect.poll(() => app.directions.length).toBe(planned + 1)
  expect(app.directions.at(-1).params.bearings).toBe('90,45;')
  await expect(page.locator('.banner')).toContainText(/\d/)
})

test('manages stops and exclusions while planning', async ({ page, app }) => {
  await planTo(page, 'Hauptbahnhof')
  await page.getByRole('button', { name: 'Stopp', exact: true }).click()
  await page.getByRole('button', { name: 'Tanken' }).click()
  await page.getByRole('button', { name: 'Als Stopp' }).first().click()
  await expect.poll(() => app.directions.at(-1).coords.length).toBe(3)
  expect(app.search.at(-1)).toContain('sar_type=isochrone')

  await page.getByRole('button', { name: 'Hauptbahnhof früher anfahren' }).click()
  await expect(page.locator('section li').first()).toContainText('Hauptbahnhof')
  await page.getByRole('button', { name: 'Autobahn' }).click()
  await expect.poll(() => app.directions.at(-1).params.exclude).toBe('motorway')
  await page.getByRole('button', { name: 'Hauptbahnhof entfernen' }).click()
  await expect.poll(() => app.directions.at(-1).coords.length).toBe(2)
})

test('explains a failed route and recovers', async ({ page, app }) => {
  app.fail.directions = { status: 200, code: 'NoRoute' }
  await page.getByRole('button', { name: 'Wohin?' }).click()
  await page.getByRole('searchbox').fill('Fernsehturm')
  await page.locator('dialog li button').first().click()
  await expect(page.getByRole('alert')).toContainText('Keine Straßenverbindung')
  await expect(start(page)).toBeDisabled()
  delete app.fail.directions
  await page.getByRole('button', { name: 'Erneut versuchen' }).click()
  await expect(start(page)).toBeEnabled()
})

test('searches once per pause in typing and remembers places', async ({ page, app }) => {
  await page.getByRole('button', { name: 'Wohin?' }).click()
  await page.getByRole('searchbox').pressSequentially('Fernsehturm', { delay: 40 })
  await expect(page.getByRole('listitem')).toHaveCount(1)
  expect(app.search).toHaveLength(1)
  await page.getByRole('button', { name: 'Fernsehturm speichern' }).click()
  await page.getByRole('button', { name: 'Zuhause', exact: true }).click()
  await page.getByRole('button', { name: 'Schließen' }).click()
  await page.reload()
  await page.getByRole('button', { name: 'Zuhause', exact: true }).click()
  await expect(page.locator('section li')).toContainText('Fernsehturm')
})

test('offers to continue an interrupted drive', async ({ page, app }) => {
  await planTo(page, 'Hauptbahnhof')
  await start(page).click()
  await expect(page.locator('.banner')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Fortsetzen' }).click()
  await expect(start(page)).toBeEnabled()
  expect(app.directions.length).toBeGreaterThan(1)
})

test('simulates without any GPS', async ({ page, api }) => {
  await installGps(page, null)
  await page.goto('./?to=52.5287,13.4151&name=Testziel')
  await expect(page.getByText('Testziel')).toBeVisible()
  await expect(start(page)).toBeDisabled()
  await page.getByRole('button', { name: 'Simulation' }).click()
  await expect(page.locator('.banner')).toBeVisible()
  await expect.poll(async () => Number(await page.locator('.figures').filter({ hasText: /^\d+$/ }).first().textContent()), { timeout: 15_000 }).toBeGreaterThan(10)
  expect(api.directions).toHaveLength(1)
})

test('says what to do when location access is denied', async ({ page, api }) => {
  await installGps(page, null)
  await page.goto('./')
  await expect(page.getByRole('status')).toContainText('Suche GPS-Signal')
  await page.evaluate(() => window.__gps.fail(1))
  await expect(page.getByRole('status')).toContainText('Standort gesperrt')
  expect(api.directions).toHaveLength(0)
})

test('picks a destination by long press on the map', async ({ page, app }) => {
  await page.getByRole('radio', { name: 'Karte' }).click()
  await page.waitForTimeout(1500)
  await page.mouse.click(200, 380, { button: 'right' })
  await expect(page.getByText('Goethestraße 7').first()).toBeVisible()
  expect(app.directions).toHaveLength(1)
})

test('asks for a new token when Mapbox rejects the current one', async ({ page, api }) => {
  await installGps(page)
  await page.route('**/styles/v1/**', (route) => route.fulfill({ status: 401, json: { message: 'Not Authorized' } }))
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'Karte freischalten' })).toBeVisible()
  await page.getByRole('textbox').fill('sk.secret')
  await page.getByRole('button', { name: /Speichern/ }).click()
  await expect(page.getByRole('alert')).toContainText('pk.')
  await page.unroute('**/styles/v1/**')
  await page.getByRole('textbox').fill('pk.eyJ1IjoieCJ9.other')
  await page.getByRole('button', { name: /Speichern/ }).click()
  await expect(page.getByRole('button', { name: 'Wohin?' })).toBeVisible()
  expect(api.directions).toHaveLength(0)
})

test('starts offline once it has been opened before', async ({ page, app, context }) => {
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Wohin?' })).toBeVisible()
  expect(app.directions).toHaveLength(0)
})
