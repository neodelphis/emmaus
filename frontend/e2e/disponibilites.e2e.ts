import { randomUUID } from 'node:crypto'
import { env } from 'node:process'
import { expect, test as base, type Locator, type Page } from '@playwright/test'
import { initialsOf } from '../src/lib/names'
import {
  addDays,
  formatDayDate,
  formatFullDayDate,
  formatVolunteerWeek,
  parseIsoDate,
  WEEKDAYS,
} from '../src/lib/dates'
import type { AdminUser, OpeningHours, SiteCode, VolunteerAccess, WeekView } from '../src/types'

interface Scenario {
  admin: Page
  volunteer: Page
  day: Locator
  name: string
  date: string
  periodStart: string
}

const test = base.extend<{ scenario: Scenario }>({
  scenario: async ({ browser, page, baseURL, viewport, isMobile, hasTouch }, runScenario) => {
    const email = env.EMMAUS_E2E_ADMIN_EMAIL
    const password = env.EMMAUS_E2E_ADMIN_PASSWORD
    if (!baseURL || !email || !password) {
      throw new Error('Démarrez la suite avec npm run test:e2e.')
    }

    const adminContext = await browser.newContext({
      baseURL, viewport, isMobile, hasTouch, locale: 'fr-FR', timezoneId: 'Europe/Paris',
    })
    try {
      const admin = await adminContext.newPage()
      await admin.goto('/admin/connexion')
      await admin.getByLabel('Adresse courriel').fill(email)
      await admin.getByLabel('Mot de passe', { exact: true }).fill(password)
      await admin.getByRole('button', { name: 'Se connecter' }).click()
      await expect(admin.getByRole('heading', { name: 'Planning de la semaine' })).toBeVisible()

      const firstName = 'Camille'
      const lastName = `Test ${randomUUID().slice(0, 8)}`
      const created = await admin.request.post('/api/admin/volunteers', {
        data: {
          first_name: firstName,
          last_name: lastName,
          gender: 'femme',
          default_site: 'les-essarts',
        },
      })
      expect(created.status(), 'Création du bénévole fictif').toBe(201)
      const { link } = await created.json() as { link: string }

      const personalLink = new URL(link)
      const access = await readAccess(page, () => page.goto(personalLink.pathname + personalLink.hash))
      const period = access.periods.find(({ start, days }) =>
        start > addDays(access.today, 1) && days.every(({ editable }) => editable),
      )
      if (!period) throw new Error('Aucune période de service complète modifiable.')

      const date = period.start
      const name = `${firstName} ${lastName}`
      const periodLabel = formatVolunteerWeek(period.start, period.end, 'short')
      await page.getByRole('button', { name: periodLabel, exact: true }).click()
      const day = page.getByRole('group', { name: `Disponibilité du ${formatFullDayDate(date).toLowerCase()}` })
      await expect(day).toBeVisible()
      await expect(page.getByRole('heading', { name: formatFullDayDate(date), exact: true })).toBeVisible()

      await runScenario({ admin, volunteer: page, day, name, date, periodStart: period.start })
    } finally {
      await adminContext.close()
    }
  },
})

base('la confirmation de réinitialisation affiche MailHog seulement si l’API l’indique', async ({ page }) => {
  const mailhogHint = page.getByText('En développement local, consultez MailHog pour lire le message.')

  await page.goto('/admin/mot-de-passe-oublie')
  await page.getByLabel('Adresse courriel').fill('compte-inexistant@example.com')
  await page.getByRole('button', { name: 'Envoyer le lien' }).click()
  await expect(page.getByRole('heading', { name: 'Demande envoyée' })).toBeVisible()
  await expect(mailhogHint).toHaveCount(0)

  await page.route('**/api/admin/auth/forgot-password', (route) =>
    route.fulfill({ status: 202, json: { show_mailhog: true } }),
  )
  await page.reload()
  await page.getByLabel('Adresse courriel').fill('compte-inexistant@example.com')
  await page.getByRole('button', { name: 'Envoyer le lien' }).click()
  await expect(mailhogHint).toBeVisible()
})

async function readAccess(page: Page, navigate: () => Promise<unknown>): Promise<VolunteerAccess> {
  const [response] = await Promise.all([
    page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/api/volunteer' && response.request().method() === 'GET',
    ),
    navigate(),
  ])
  expect(response.ok(), 'Chargement du lien personnel').toBe(true)
  return await response.json() as VolunteerAccess
}

async function submitDays(scenario: Scenario, button: Locator) {
  const { volunteer, periodStart } = scenario
  const [response] = await Promise.all([
    volunteer.waitForResponse((response) =>
      new URL(response.url()).pathname === `/api/volunteer/periods/${periodStart}` &&
      response.request().method() === 'PUT',
    ),
    button.click(),
  ])
  expect(response.ok(), 'Sauvegarde des disponibilités').toBe(true)
  return response
}

async function save(scenario: Scenario) {
  const { volunteer } = scenario
  const response = await submitDays(scenario, volunteer.getByRole('button', { name: 'Enregistrer' }))
  await expect(volunteer.getByText('Votre réponse est à jour.', { exact: true })).toBeVisible()
  return response
}

async function selectVolunteerPeriod({ volunteer, date, periodStart }: Scenario) {
  const periodButton = volunteer.getByRole('button', {
    name: formatVolunteerWeek(periodStart, addDays(periodStart, 4), 'short'),
    exact: true,
  })
  await periodButton.click()
  await expect(volunteer.getByRole('group', {
    name: `Disponibilité du ${formatFullDayDate(date).toLowerCase()}`,
  })).toBeVisible()
}

function volunteerDayToggle(page: Page, date: string) {
  return page.getByRole('button', { name: formatFullDayDate(date), exact: true })
}

async function openVolunteerDay(page: Page, date: string) {
  const toggle = volunteerDayToggle(page, date)
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click()
  const group = page.getByRole('group', {
    name: `Disponibilité du ${formatFullDayDate(date).toLowerCase()}`,
  })
  await expect(group).toBeVisible()
  return group
}

async function reloadVolunteer(scenario: Scenario) {
  const { volunteer } = scenario
  const access = await readAccess(volunteer, () => volunteer.reload())
  // Après un rechargement, la première période redevient active.
  await selectVolunteerPeriod(scenario)
  return access
}

async function openDemoVolunteer(scenario: Scenario, name: string) {
  const { admin, volunteer } = scenario
  const list = await admin.request.get('/api/admin/volunteers')
  expect(list.ok()).toBe(true)
  const people = await list.json() as { id: string; name: string }[]
  const person = people.find((item) => item.name === name)
  if (!person) throw new Error(`Bénévole de démonstration introuvable (${name}).`)
  const personalAccess = await admin.request.get(`/api/admin/volunteers/${person.id}/link`)
  expect(personalAccess.ok()).toBe(true)
  const { link } = await personalAccess.json() as { link: string }
  const url = new URL(link)
  await readAccess(volunteer, () => volunteer.goto(url.pathname + url.hash))
  await selectVolunteerPeriod(scenario)
  return person
}

interface ExpectedPresence {
  morning?: string
  afternoon?: string
  bands: string[]
}

async function expectMealAligned(chart: Locator, bands: Locator) {
  const meal = chart.getByTitle(/^repas \d{2}:\d{2} – \d{2}:\d{2}/)
  await expect(meal).toBeVisible()
  const edges = await bands.evaluateAll((elements) => elements.map((element) => {
    const { left, right } = element.getBoundingClientRect()
    return { left, right }
  }))
  const block = await meal.boundingBox()
  if (!block || edges.length === 0) throw new Error('Repas ou bandes de présence invisibles.')
  expect(block.x).toBeCloseTo(Math.min(...edges.map(({ left }) => left)), 0)
  expect(block.x + block.width).toBeCloseTo(Math.max(...edges.map(({ right }) => right)), 0)
}

async function checkPlanning(
  { admin, date, name, periodStart }: Scenario,
  site: SiteCode,
  presence: ExpectedPresence,
) {
  await admin.goto('/admin/semaine')
  await admin.getByLabel('Choisir un site').selectOption(site)
  const [updated] = await Promise.all([
    admin.waitForResponse((response) => {
      const target = new URL(response.url())
      return target.pathname === '/api/admin/week' && response.request().method() === 'GET' &&
        target.searchParams.get('period_start') === periodStart &&
        target.searchParams.get('site') === site
    }),
    admin.getByLabel('Choisir une période').selectOption(periodStart),
  ])
  expect(updated.ok(), 'Chargement du planning de la période et du site').toBe(true)

  await admin.getByRole('button', { name: formatDayDate(date), exact: true }).click()
  await admin.getByRole('tab', { name: 'Liste' }).click()
  const list = admin.getByRole('article').filter({
    has: admin.getByRole('heading').filter({ hasText: formatDayDate(date) }),
  })
  await expect(list).toBeVisible()
  await expect(admin.getByText('Indisponible (non affiché)', { exact: true })).toHaveCount(0)
  for (const [label, hours] of [
    ['matin', presence.morning],
    ['après-midi', presence.afternoon],
  ] as const) {
    const half = list.locator('section').filter({ has: admin.getByText(label, { exact: true }) })
    const entry = half.getByText(name, { exact: true })
    if (hours) {
      await expect(entry).toBeVisible()
      await expect(entry.locator('xpath=ancestor::div[@title][1]'))
        .toHaveCSS('background-color', 'rgb(236, 253, 245)')
      await expect(entry.locator('..').getByText(hours, { exact: true })).toBeVisible()
    } else {
      await expect(entry).toHaveCount(0)
    }
  }

  await admin.getByRole('tab', { name: 'Planning' }).click()
  const timeline = admin.getByRole('article').filter({
    has: admin.getByRole('heading').filter({ hasText: formatDayDate(date) }),
  })
  await expect(timeline).toBeVisible()
  await expect(timeline.getByLabel(new RegExp(`^${name}, `))).toHaveCount(presence.bands.length)
  for (const hours of presence.bands) {
    const band = timeline.getByLabel(`${name}, ${hours}`, { exact: true })
    await expect(band).toBeVisible()
    await expect(band).toHaveCSS('background-color', 'rgb(236, 253, 245)')
  }
  if (presence.bands.length > 0) {
    await expectMealAligned(timeline, timeline.getByLabel(/, \d{2}:\d{2} – \d{2}:\d{2}$/))
  }
  return timeline
}

async function expectFullDayBandsAligned(chart: Locator, name: string, morning: string, afternoon: string) {
  const first = chart.getByLabel(`${name}, ${morning}`, { exact: true })
  const second = chart.getByLabel(`${name}, ${afternoon}`, { exact: true })
  await expect(first.locator('p')).toHaveText(initialsOf(name))
  await expect(second.locator('p')).toHaveText(initialsOf(name))
  const [firstBox, secondBox] = await Promise.all([first.boundingBox(), second.boundingBox()])
  if (!firstBox || !secondBox) throw new Error('Bandes de la journée complète invisibles.')
  expect(secondBox.x).toBeCloseTo(firstBox.x, 0)
  expect(secondBox.width).toBeCloseTo(firstBox.width, 0)
  expect(secondBox.y).toBeGreaterThan(firstBox.y + firstBox.height)
  return firstBox
}

for (const [choice, hours] of [['Matin', '08:00 – 12:15'], ['Après-midi', '14:00 – 18:00']]) {
  test(`une présence ${choice.toLowerCase()} reste dans la bonne demi-journée`, async ({ scenario }) => {
    const choiceButton = scenario.day.getByRole('button', { name: choice, exact: true })
    await choiceButton.click()
    await save(scenario)
    await reloadVolunteer(scenario)
    await expect(choiceButton).toHaveAttribute('aria-pressed', 'true')

    const half = choice === 'Matin' ? 'morning' : 'afternoon'
    await checkPlanning(scenario, 'les-essarts', { [half]: hours, bands: [hours] })
  })
}

test('les choix de disponibilité et leurs horaires partagent le même fond vert', async ({
  scenario: { day },
}) => {
  const green = 'rgb(236, 253, 245)'
  const hours = day.getByRole('group', { name: 'Horaires', exact: true })
  for (const label of ['Matin', 'Après-midi']) {
    const choice = day.getByRole('button', { name: label, exact: true })
    await choice.click()
    await expect(choice).toHaveCSS('background-color', green)
    await expect(hours).toHaveCSS('background-color', green)
  }
  await day.getByRole('button', { name: 'Ajouter aussi le matin' }).click()
  await expect(day.getByRole('group', { name: 'Horaires du second créneau' }))
    .toHaveCSS('background-color', green)

  const fullDay = day.locator('label').filter({ hasText: 'Toute la journée' })
  await fullDay.click()
  await expect(fullDay).toHaveCSS('background-color', green)
  await expect(hours).toHaveCSS('background-color', green)
})

async function verifyFullDay(scenario: Scenario) {
  const { day, date } = scenario
  const choice = day.getByRole('radio', { name: 'Toute la journée' })
  await day.getByText('Toute la journée', { exact: true }).click()
  await expect(day.getByRole('combobox', { name: 'de', exact: true })).toHaveValue('08:00')
  await expect(day.getByRole('combobox', { name: 'à', exact: true })).toHaveValue('18:00')
  await expect(day.getByText(/Pause du midi/)).toHaveCount(0)
  await save(scenario)

  // Le planning peut lui-même interpréter une demi-journée entière comme une journée.
  // Contrôler aussi les deux demi-journées relues depuis PostgreSQL.
  const access = await reloadVolunteer(scenario)
  await expect(choice).toBeChecked()
  const answer = access.periods.find(({ start }) => start === scenario.periodStart)
    ?.days.find((item) => item.date === date)?.answer
  const half = { kind: 'all_day', site: 'les-essarts' }
  expect(answer).toEqual({
    matin: { ...half, start: '08:00', end: '12:15' },
    apres_midi: { ...half, start: '14:00', end: '18:00' },
  })

  const chart = await checkPlanning(scenario, 'les-essarts', {
    morning: '08:00 – 12:15',
    afternoon: '14:00 – 18:00',
    bands: ['08:00 – 12:15', '14:00 – 18:00'],
  })
  await expectFullDayBandsAligned(chart, scenario.name, '08:00 – 12:15', '14:00 – 18:00')
}

test('une journée complète est enregistrée et affichée dans les deux demi-journées', async ({
  scenario,
}) => {
  await verifyFullDay(scenario)
})

test('une journée complète garde ses heures d’arrivée et de départ personnalisées', async ({
  scenario,
}) => {
  const { admin, volunteer, day, date, name, periodStart } = scenario
  await day.getByText('Toute la journée', { exact: true }).click()
  const arrival = day.getByRole('combobox', { name: 'de', exact: true })
  const departure = day.getByRole('combobox', { name: 'à', exact: true })
  await expect(arrival).toHaveValue('08:00')
  await expect(departure).toHaveValue('18:00')
  await arrival.selectOption('09:30')
  await departure.selectOption('16:30')
  await save(scenario)
  const reloaded = await reloadVolunteer(scenario)

  await expect(day.getByRole('radio', { name: 'Toute la journée' })).toBeChecked()
  await expect(arrival).toHaveValue('09:30')
  await expect(departure).toHaveValue('16:30')
  await expect(day.getByRole('button', { name: /Ajouter aussi/ })).toHaveCount(0)
  expect(reloaded.periods.find(({ start }) => start === periodStart)
    ?.days.find((item) => item.date === date)?.answer).toEqual({
    matin: { kind: 'slot', start: '09:30', end: '12:15', site: 'les-essarts' },
    apres_midi: { kind: 'slot', start: '14:00', end: '16:30', site: 'les-essarts' },
  })

  const coworker = await admin.request.post('/api/admin/volunteers', {
    data: { first_name: 'Alix', last_name: 'Matin E2E', default_site: 'les-essarts' },
  })
  expect(coworker.status()).toBe(201)
  const { link } = await coworker.json() as { link: string }
  const saved = await volunteer.request.put(`/api/volunteer/periods/${periodStart}`, {
    headers: { 'X-Volunteer-Token': new URL(link).hash.slice(1) },
    data: { days: [{ date, matin: { kind: 'all_day', site: 'les-essarts' } }] },
  })
  expect(saved.ok()).toBe(true)

  const chart = await checkPlanning(scenario, 'les-essarts', {
    morning: '09:30 – 12:15',
    afternoon: '14:00 – 16:30',
    bands: ['09:30 – 12:15', '14:00 – 16:30'],
  })
  const fullDayBand = await expectFullDayBandsAligned(chart, name, '09:30 – 12:15', '14:00 – 16:30')
  const coworkerBand = await chart.getByLabel('Alix Matin E2E, 08:00 – 12:15', { exact: true }).boundingBox()
  if (!coworkerBand) throw new Error('Bande de la présence du matin invisible.')
  expect(coworkerBand.x + coworkerBand.width).toBeLessThanOrEqual(fullDayBand.x)
  await admin.getByRole('tab', { name: 'Liste' }).click()
  await expect(admin.getByRole('button', { name: `Retirer ${name} du repas` })).toBeVisible()
  const meal = admin.locator('section:visible').filter({ has: admin.getByText('repas', { exact: true }) })
  await expect(meal.getByText(name, { exact: true })).toHaveCSS('font-size', '14px')
  await expect(meal.getByText('12:15 – 14:00', { exact: true })).toHaveCSS('font-size', '12px')
  await expect(meal.getByText(/^\d+$/)).toHaveCSS('font-size', '12px')
})

test.describe('sur mobile', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('le bandeau affiche le nom du compte sans son adresse courriel', async ({ scenario: { admin } }) => {
    const profileUrl = '/api/admin/auth/me'
    const response = await admin.request.get(profileUrl)
    expect(response.ok()).toBe(true)
    const profile = await response.json() as AdminUser
    const banner = admin.getByRole('banner')
    try {
      for (const [first_name, last_name, label] of [
        ['Camille', 'Martin', 'Camille Martin'],
        ['', '', profile.gender === 'femme' ? 'Connectée' : 'Connecté'],
      ]) {
        expect((await admin.request.patch(profileUrl, { data: { first_name, last_name } })).ok()).toBe(true)
        await admin.reload()
        await expect(banner.getByText(label, { exact: true })).toBeVisible()
        await expect(banner.getByText(profile.email, { exact: true })).toHaveCount(0)
        await expect(banner.getByRole('button', { name: 'Se déconnecter' })).toBeVisible()
      }
    } finally {
      const restored = await admin.request.patch(profileUrl, {
        data: { first_name: profile.first_name ?? '', last_name: profile.last_name ?? '' },
      })
      expect(restored.ok()).toBe(true)
    }
  })

  test('les pages d’administration partagent la typographie et les horaires tiennent sur une ligne', async ({
    scenario: { admin },
  }) => {
    await admin.setViewportSize({ width: 320, height: 844 })
    const navigation = admin.getByRole('navigation', { name: 'Administration' })
    const main = admin.getByRole('main')
    for (const [link, heading, repeatedLabel = heading] of [
      ['Planning', 'Planning de la semaine'],
      ['Bénévoles', 'Bénévoles'],
      ['Admins', 'Administrateurs'],
      ['Compte', 'Mon compte', 'Compte'],
      ['À propos', 'À propos'],
      ['Horaires', "Horaires d'ouverture", 'Horaires'],
    ]) {
      await navigation.getByRole('link', { name: link, exact: true }).click()
      await expect(main.getByRole('heading', { name: heading, level: 1 })).toHaveCSS('font-size', '28px')
      await expect(main.getByText(repeatedLabel, { exact: true }))
        .toHaveCount(repeatedLabel === heading ? 1 : 0)
      expect(await admin.evaluate(() => document.documentElement.scrollWidth), heading).toBe(320)
    }

    await expect(admin.getByText('de', { exact: true }).first()).toHaveCSS('font-size', '14px')
    await expect(admin.getByText('à', { exact: true }).first()).toHaveCSS('font-size', '14px')
    const opening = admin.getByLabel('de (ouverture du mardi)', { exact: true })
    const closing = admin.getByLabel('à (fin du matin du mardi)', { exact: true })
    await expect(opening).toHaveCSS('font-size', '16px')
    await expect(closing).toHaveCSS('font-size', '16px')
    const start = await opening.boundingBox()
    const end = await closing.boundingBox()
    if (!start || !end) throw new Error('Horaires d’ouverture invisibles')
    expect(start.x + start.width).toBeLessThan(end.x)
    expect(start.y).toBe(end.y)
    expect(end.x + end.width).toBeLessThan(320)
  })

  test('le titre et les sélecteurs d’horaires tiennent sur une seule ligne', async ({
    scenario: { volunteer, day },
  }) => {
    await volunteer.setViewportSize({ width: 320, height: 844 })
    await day.getByRole('button', { name: 'Matin', exact: true }).click()
    for (const label of ['Horaires', 'de', 'à']) {
      await expect(day.getByText(label, { exact: true })).toHaveCSS('font-size', '14px')
      await expect(day.getByText(label, { exact: true })).toHaveCSS('font-weight', '500')
    }
    const title = await day.getByText('Horaires', { exact: true }).boundingBox()
    const start = await day.getByRole('combobox', { name: 'de', exact: true }).boundingBox()
    const end = await day.getByRole('combobox', { name: 'à', exact: true }).boundingBox()
    if (!title || !start || !end) throw new Error('Horaires invisibles')
    expect(title.x + title.width).toBeLessThan(start.x)
    expect(start.x + start.width).toBeLessThan(end.x)
    expect(title.y + title.height / 2).toBeCloseTo(start.y + start.height / 2, 0)
    expect(start.y).toBe(end.y)
    expect(await volunteer.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  })

  test('la typographie des disponibilités reste lisible sur un écran étroit', async ({
    scenario: { volunteer, day, date },
  }) => {
    await volunteer.setViewportSize({ width: 320, height: 844 })
    await expect(volunteer.getByRole('heading', { level: 1 })).toHaveCSS('font-size', '28px')
    await expect(volunteer.getByRole('heading', { level: 2 })).toHaveCSS('font-size', '20px')
    const dateToggle = volunteerDayToggle(volunteer, date)
    const dayLabel = dateToggle.getByText(formatFullDayDate(date), { exact: true })
    await expect(dayLabel).toHaveCSS('font-size', '16px')
    await expect(dayLabel).toHaveCSS('color', 'rgb(6, 95, 70)')
    const dayCard = volunteer.getByRole('article').filter({ has: dateToggle })
    await expect(dayCard).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await expect(dayCard).toHaveCSS('border-top-left-radius', '12px')
    const weekPanel = volunteer.getByRole('navigation', { name: 'Semaines de disponibilité' }).locator('..')
    await expect(weekPanel).toHaveCSS('background-color', 'rgb(245, 245, 244)')
    await expect(weekPanel).toHaveCSS('border-top-left-radius', '16px')
    await expect(weekPanel).toHaveCSS('border-top-right-radius', '16px')
    expect(await dayCard.evaluate((card) =>
      card.nextElementSibling!.getBoundingClientRect().top - card.getBoundingClientRect().bottom,
    )).toBe(10)
    await expect(volunteer.getByText('À renseigner', { exact: true })).toHaveCSS('font-size', '14px')

    await day.getByRole('button', { name: 'Matin', exact: true }).click()
    await expect(day.getByRole('combobox', { name: 'de', exact: true })).toHaveCSS('font-size', '16px')
    await expect(volunteer.getByRole('button', { name: 'Enregistrer', exact: true }))
      .toHaveCSS('font-size', '16px')

    const boxes = []
    for (const label of ['Matin', 'Après-midi', 'Toute la journée', 'Indisponible']) {
      const choice = day.getByText(label, { exact: true })
      await expect(choice).toHaveCSS('font-size', '16px')
      expect(await choice.evaluate((element) => {
        const text = document.createRange()
        text.selectNodeContents(element)
        const column = element.closest('label, button')!.getBoundingClientRect()
        const bounds = text.getBoundingClientRect()
        return bounds.left >= column.left && bounds.right <= column.right
      })).toBe(true)
      const box = await choice.locator('xpath=ancestor::*[self::label or self::button][1]').boundingBox()
      if (!box) throw new Error(`Choix invisible (${label})`)
      expect(box.height).toBeGreaterThanOrEqual(44)
      boxes.push(box)
    }
    const [morning, afternoon, whole, unavailable] = boxes
    expect(morning.y).toBe(afternoon.y)
    expect(whole.y).toBe(unavailable.y)
    expect(morning.y).toBeLessThan(whole.y)
    expect(morning.x).toBe(whole.x)
    expect(afternoon.x).toBe(unavailable.x)
    expect(morning.width + afternoon.width).toBeGreaterThan(280)
    const site = await day.getByRole('combobox', { name: 'Site de la journée' }).boundingBox()
    const presences = await day.getByRole('button', { name: 'Présences', exact: true }).boundingBox()
    expect(site).toMatchObject({ x: morning.x, width: morning.width, height: morning.height })
    expect(presences).toMatchObject({
      x: afternoon.x, width: afternoon.width, height: afternoon.height, y: site?.y,
    })
    await expect(day.getByRole('combobox', { name: 'de', exact: true })).toHaveValue('08:00')
    await expect(day.getByRole('combobox', { name: 'à', exact: true })).toHaveValue('12:15')

    expect(await volunteer.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320)
  })

  test('une journée complète est enregistrée et affichée dans les deux demi-journées', async ({
    scenario,
  }) => {
    await verifyFullDay(scenario)
  })

  test('toutes les bandes simultanées tiennent sur un écran étroit', async ({ scenario }) => {
    const { admin, volunteer, periodStart } = scenario
    const date = addDays(periodStart, 1)

    async function addPresences(first: number, last: number) {
      for (let index = first; index <= last; index++) {
        const created = await admin.request.post('/api/admin/volunteers', {
          data: { first_name: 'Équipe', last_name: `Mobile ${index}`, default_site: 'les-essarts' },
        })
        expect(created.status()).toBe(201)
        const { link } = await created.json() as { link: string }
        const token = new URL(link).hash.slice(1)
        const saved = await volunteer.request.put(`/api/volunteer/periods/${periodStart}`, {
          headers: { 'X-Volunteer-Token': token },
          data: {
            days: [{ date, matin: { kind: 'slot', start: '08:00', end: '12:15', site: 'les-essarts' } }],
          },
        })
        expect(saved.ok()).toBe(true)
      }
    }

    await addPresences(1, 10)
    await admin.getByLabel('Choisir un site').selectOption('les-essarts')
    await admin.getByLabel('Choisir une période').selectOption(periodStart)
    const dayButton = admin.getByRole('button', { name: formatDayDate(date), exact: true })
    await expect(dayButton).toHaveText(new RegExp(`^Mer\\s*${parseIsoDate(date).getDate()}$`))
    await dayButton.click()
    await admin.getByRole('tab', { name: 'Planning' }).click()

    const chart = admin.getByRole('article').filter({
      has: admin.getByRole('heading').filter({ hasText: formatDayDate(date) }),
    })
    const firstBand = chart.getByLabel('Équipe Mobile 1, 08:00 – 12:15', { exact: true })
    await admin.setViewportSize({ width: 320, height: 844 })
    await expect(firstBand.locator('p')).toHaveCSS('flex-direction', 'column')
    await expect(firstBand.locator('p span')).toHaveCount(2)

    await admin.setViewportSize({ width: 900, height: 844 })
    await expect(firstBand.locator('p')).toHaveCSS('display', 'block')
    await expect(firstBand.locator('p span')).toHaveCount(0)

    await addPresences(11, 32)
    await admin.setViewportSize({ width: 320, height: 680 })
    await admin.getByRole('button', { name: 'Actualiser la semaine' }).click()

    const bands = chart.getByLabel(/^Équipe Mobile \d+, 08:00 – 12:15$/)
    await expect(bands).toHaveCount(32)
    await expect(bands.locator('p')).toHaveCount(0)
    const bounds = await chart.boundingBox()
    if (!bounds) throw new Error('Planning horaire masqué.')
    const positions = await bands.evaluateAll((elements) => elements.map((element) => {
      const { left, right, width } = element.getBoundingClientRect()
      return { left, right, width }
    }))
    positions.sort((left, right) => left.left - right.left)
    for (const [index, band] of positions.entries()) {
      expect(band.width).toBeGreaterThan(0)
      expect(band.left).toBeGreaterThanOrEqual(positions[index - 1]?.right ?? bounds.x)
      expect(band.right).toBeLessThanOrEqual(Math.min(bounds.x + bounds.width, 320))
    }
    await expect(chart.getByText('repas : personne', { exact: true })).toBeVisible()
    await expectMealAligned(chart, bands)
    const chartHeader = chart.locator('header')
    await expect(chartHeader.getByText('32 personnes disponibles', { exact: true })).toBeVisible()
    await expect(chartHeader.getByText(/^Ouvert de /)).toHaveCount(0)
    expect(await chartHeader.getByRole('heading').evaluate(
      (heading) => getComputedStyle(heading, '::first-letter').textTransform,
    )).toBe('uppercase')

    await admin.getByRole('tab', { name: 'Liste' }).click()
    const list = admin.getByRole('article').filter({
      has: admin.getByRole('heading').filter({ hasText: formatDayDate(date) }),
    })
    const header = list.locator('header')
    expect(await header.getByRole('heading').evaluate(
      (heading) => getComputedStyle(heading, '::first-letter').textTransform,
    )).toBe('uppercase')
    for (const label of ['matin', 'repas', 'après-midi']) {
      await expect(list.getByText(label, { exact: true })).toHaveCSS('text-transform', 'none')
    }
    await expect(header.getByText('32 personnes disponibles', { exact: true })).toBeVisible()
    await expect(header.getByText(/^\d{2}:\d{2} – \d{2}:\d{2}$/)).toHaveCount(0)
    await expect(header.getByText(/indisponible/i)).toHaveCount(0)
    const name = list.getByText('Équipe Mobile 32', { exact: true })
    const row = list.getByTitle(/Équipe Mobile 32 · 08:00 – 12:15/)
    const hours = row.getByText('08:00 – 12:15', { exact: true })
    await expect(name).toHaveCSS('font-size', '14px')
    await expect(hours).toHaveCSS('font-size', '12px')
    const nameBounds = await name.boundingBox()
    const hoursBounds = await hours.boundingBox()
    if (!nameBounds || !hoursBounds) throw new Error('Présence invisible')
    expect(hoursBounds.y).toBeGreaterThanOrEqual(nameBounds.y + nameBounds.height)
    expect(hoursBounds.x).toBe(nameBounds.x)
  })
})

test('les chevrons sélectionnent la semaine voisine et ajustent les deux boutons visibles', async ({
  scenario: { volunteer },
}) => {
  const { periods } = await readAccess(volunteer, () => volunteer.reload())
  const navigation = volunteer.getByRole('navigation', { name: 'Semaines de disponibilité' })
  const previous = navigation.getByRole('button', { name: 'Semaine précédente' })
  const next = navigation.getByRole('button', { name: 'Semaine suivante' })
  const weeks = navigation.locator('button[aria-pressed]')
  const last = periods.length - 1

  const expectSelection = async (windowStart: number, selected: number) => {
    await expect(weeks).toHaveText(periods.slice(windowStart, windowStart + 2).map(
      ({ start, end }) => formatVolunteerWeek(start, end, 'short'),
    ))
    await expect(weeks.nth(selected - windowStart)).toHaveAttribute('aria-pressed', 'true')
    const { start, end } = periods[selected]
    await expect(volunteer.getByRole('heading', {
      name: formatVolunteerWeek(start, end, 'title'),
      exact: true,
    })).toBeVisible()
  }

  await expectSelection(0, 0)
  await expect(previous).toHaveCount(0)
  await next.click()
  await expectSelection(1, 1)

  await (await openVolunteerDay(volunteer, periods[1].start))
    .getByText('Indisponible', { exact: true }).click()
  volunteer.once('dialog', (dialog) => dialog.dismiss())
  await previous.click()
  await expectSelection(1, 1)
  await expect(volunteer.getByRole('button', { name: 'Enregistrer', exact: true })).toBeEnabled()

  volunteer.once('dialog', (dialog) => dialog.accept())
  await previous.click()
  await expectSelection(0, 0)
  for (let index = 1; index <= last; index++) {
    await next.click()
    await expectSelection(Math.min(index, last - 1), index)
  }
  await expect(next).toHaveCount(0)
  await previous.click()
  await expectSelection(last - 1, last - 1)
})

test('la validation directe conserve les autres propositions et les modifications en cours', async ({ scenario }) => {
  const { admin, volunteer, day, date, periodStart } = scenario
  const marie = await openDemoVolunteer(scenario, 'Marie Dupont')

  const dayOn = (offset: number) => openVolunteerDay(volunteer, addDays(date, offset))
  const toggleOn = (offset: number) => volunteerDayToggle(volunteer, addDays(date, offset))
  const keep = (group: Locator) => group.getByRole('button', { name: 'Valider', exact: true })
  for (let offset = 0; offset < 5; offset++) {
    await expect(toggleOn(offset)).toHaveAttribute('aria-expanded', 'true')
  }
  await expect(toggleOn(1)).toHaveAccessibleDescription('Proposition à valider')
  await toggleOn(1).click()
  await expect(toggleOn(1)).toHaveAttribute('aria-expanded', 'false')
  await expect(toggleOn(1)).toHaveAccessibleDescription('Proposition à valider')
  await expect(day).toBeVisible()
  const wednesday = await dayOn(1)
  await expect(keep(wednesday)).toBeVisible()
  await expect(wednesday.locator('[data-proposed="true"]')).not.toHaveCount(0)
  await wednesday.getByRole('button', { name: 'Après-midi', exact: true }).click()
  const wednesdayStart = wednesday.getByRole('combobox', { name: 'de', exact: true })
  await wednesdayStart.selectOption('14:00')
  await expect(toggleOn(1)).toHaveAccessibleDescription(/À enregistrer/)
  await expect(wednesday.locator('[data-proposed="true"]')).toHaveCount(0)
  await toggleOn(1).click()
  const accepted = await submitDays(scenario, keep(day))
  expect(accepted.request().postDataJSON().days.map((item: { date: string }) => item.date))
    .toEqual([date])
  await expect(keep(day)).toHaveCount(0)
  await expect(volunteer.getByText('La proposition a été enregistrée.', { exact: true })).toBeVisible()
  await expect(toggleOn(2)).toHaveAccessibleDescription('Proposition à valider')
  await dayOn(1)
  await expect(wednesdayStart).toHaveValue('14:00')
  await expect(volunteer.getByRole('button', { name: 'Enregistrer', exact: true })).toBeEnabled()
  const friday = await dayOn(3)
  await expect(friday.getByRole('radio', { name: 'Indisponible' })).not.toBeChecked()
  await friday.getByText('Indisponible', { exact: true }).click()
  const edited = await save(scenario)
  await expect(volunteer.getByText('Vos disponibilités ont été enregistrées.', { exact: true })).toBeVisible()
  expect(edited.request().postDataJSON().days.map((item: { date: string }) => item.date))
    .toEqual([addDays(date, 1), addDays(date, 3)])
  await reloadVolunteer(scenario)
  await expect(toggleOn(2)).toHaveAccessibleDescription('Proposition à valider')
  await expect(toggleOn(4)).toHaveAccessibleDescription('Proposition à valider')
  await dayOn(1)
  await expect(wednesday.getByRole('combobox', { name: 'de', exact: true })).toHaveValue('14:00')
  await dayOn(3)
  await expect(friday.getByRole('radio', { name: 'Indisponible' })).toBeChecked()

  const planning = await admin.request.get(`/api/admin/week?period_start=${periodStart}&site=vaire`)
  expect(planning.ok()).toBe(true)
  const week = await planning.json() as WeekView
  const row = week.volunteers.find(({ id }) => id === marie.id)
  expect(row?.days.map(({ status }) => status))
    .toEqual(['all_day', 'slot', 'unanswered', 'unavailable', 'unanswered'])
  await checkPlanning({ ...scenario, name: marie.name }, 'vaire', {
    morning: '08:00 – 12:15',
    afternoon: '14:00 – 18:00',
    bands: ['08:00 – 12:15', '14:00 – 18:00'],
  })
})

test('la proposition du mercredi de Paul s’arrête à 12 h 15 et peut être enregistrée', async ({ scenario }) => {
  const { volunteer, periodStart } = scenario
  await openDemoVolunteer(scenario, 'Paul Durand')
  const date = addDays(periodStart, 1)
  const day = await openVolunteerDay(volunteer, date)
  await expect(day.getByRole('button', { name: 'Matin', exact: true }))
    .toHaveAttribute('aria-pressed', 'true')
  await expect(day.getByRole('combobox', { name: 'de', exact: true })).toHaveValue('10:00')
  const end = day.getByRole('combobox', { name: 'à', exact: true })
  await expect(end).toHaveValue('12:15')
  const choices = await end.locator('option').allTextContents()
  expect(choices.slice(-4)).toEqual(['11:00', '11:30', '12:00', '12:15'])
  await expect(end.getByRole('option', { name: /hors horaires/ })).toHaveCount(0)
  const keep = day.getByRole('button', { name: 'Valider', exact: true })
  const endpoint = `**/api/volunteer/periods/${periodStart}`
  await volunteer.route(endpoint, (route) => route.fulfill({
    status: 503,
    json: { detail: 'Enregistrement temporairement indisponible.' },
  }), { times: 1 })
  await keep.click()
  await expect(volunteer.getByRole('alert').filter({
    hasText: 'Enregistrement temporairement indisponible.',
  }).first()).toBeVisible()
  await expect(keep).toBeEnabled()
  await submitDays(scenario, keep)
  await expect(keep).toHaveCount(0)
  await expect(volunteer.getByRole('button', { name: 'Enregistrer', exact: true })).toBeDisabled()
  const access = await reloadVolunteer(scenario)
  const period = access.periods.find(({ start }) => start === periodStart)
  expect(period?.days.find((item) => item.date === date)?.answer).toEqual({
    matin: { kind: 'slot', start: '10:00', end: '12:15', site: 'vaire' },
    apres_midi: null,
  })
})

test('un créneau ajusté est affiché avec ses heures exactes', async ({ scenario }) => {
  const { day } = scenario
  const start = day.getByRole('combobox', { name: 'de', exact: true })
  const end = day.getByRole('combobox', { name: 'à', exact: true })
  await day.getByRole('button', { name: 'Matin', exact: true }).click()
  await start.selectOption('10:00')
  await end.selectOption('11:00')
  await save(scenario)
  await reloadVolunteer(scenario)
  await expect(start).toHaveValue('10:00')
  await expect(end).toHaveValue('11:00')
  await checkPlanning(scenario, 'les-essarts', { morning: '10:00 – 11:00', bands: ['10:00 – 11:00'] })
})

test('passer à indisponible retire une présence déjà affichée', async ({ scenario }) => {
  const { day } = scenario
  await day.getByRole('button', { name: 'Matin', exact: true }).click()
  await save(scenario)
  await checkPlanning(scenario, 'les-essarts', { morning: '08:00 – 12:15', bands: ['08:00 – 12:15'] })

  await day.getByText('Indisponible', { exact: true }).click()
  await save(scenario)
  await reloadVolunteer(scenario)
  await expect(day.getByRole('radio', { name: 'Indisponible' })).toBeChecked()
  await checkPlanning(scenario, 'les-essarts', { bands: [] })
})

test('chaque site affiche uniquement sa demi-journée', async ({ scenario }) => {
  const { day } = scenario
  const secondSite = day.getByRole('combobox', { name: /^Site(?! de la journée)/ })
  await day.getByRole('button', { name: 'Matin', exact: true }).click()
  await day.getByLabel('Site de la journée').selectOption('vaire')
  await day.getByRole('button', { name: 'Ajouter aussi l’après-midi' }).click()
  await secondSite.selectOption('les-essarts')
  await save(scenario)
  await reloadVolunteer(scenario)
  await expect(day.getByLabel('Site de la journée')).toHaveValue('vaire')
  await expect(secondSite).toHaveValue('les-essarts')

  await checkPlanning(scenario, 'vaire', { morning: '08:00 – 12:15', bands: ['08:00 – 12:15'] })
  await checkPlanning(scenario, 'les-essarts', { afternoon: '14:00 – 18:00', bands: ['14:00 – 18:00'] })
})

test('le bénévole affiche les prénoms par demi-journée et par site', async ({ scenario }) => {
  const { admin, volunteer, day, date, periodStart } = scenario
  const firstName = `Alix ${randomUUID().slice(0, 8)}`
  const lastName = 'Présence E2E'
  const coworker = await admin.request.post('/api/admin/volunteers', {
    data: { first_name: firstName, last_name: lastName },
  })
  expect(coworker.status()).toBe(201)
  const { link } = await coworker.json() as { link: string }
  const saved = await volunteer.request.put(`/api/volunteer/periods/${periodStart}`, {
    headers: { 'X-Volunteer-Token': new URL(link).hash.slice(1) },
    data: { days: [{
      date,
      matin: { kind: 'all_day', site: 'les-essarts' },
      apres_midi: { kind: 'all_day', site: 'vaire' },
    }] },
  })
  expect(saved.ok()).toBe(true)

  const toggle = day.getByRole('button', { name: 'Présences', exact: true })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(toggle).toHaveCSS('border-top-color', 'rgb(2, 132, 199)')
  await expect(toggle).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await toggle.click()
  const essarts = day.getByRole('region', { name: 'Présences déclarées aux Essarts' })
  await expect(essarts).toHaveCSS('background-color', 'rgb(240, 249, 255)')
  await expect(essarts.locator('dd').first()).toContainText(firstName)
  await expect(essarts.locator('dd').last()).not.toContainText(firstName)
  await expect(essarts).not.toContainText(lastName)
  await expect(essarts).not.toContainText(/\d{2}:\d{2}/)

  await day.getByLabel('Site de la journée').selectOption('vaire')
  const vaire = day.getByRole('region', { name: 'Présences déclarées à Vairé' })
  await expect(vaire.locator('dd').last()).toContainText(firstName)
  await expect(vaire.locator('dd').first()).not.toContainText(firstName)
  await vaire.getByRole('button', { name: 'Fermer les présences' }).click()
  await expect(vaire).toBeHidden()
  await expect(toggle).toBeFocused()
})

test('la vue semaine grise seulement les jours passés', async ({ scenario }) => {
  const { admin, periodStart } = scenario
  const response = await admin.request.get('/api/admin/week')
  expect(response.ok()).toBe(true)
  const week = await response.json() as WeekView
  const pastWeek = week.options.find(({ start }) => start < week.period_start)
  if (!pastWeek) throw new Error('Aucune période passée dans le planning.')

  const period = admin.getByLabel('Choisir une période')
  const weekday = parseIsoDate(week.today).getDay() || 7
  await expect(period).toHaveValue(addDays(week.today, 2 - weekday))
  for (const start of [week.period_start, pastWeek.start, periodStart]) {
    await period.selectOption(start)
    for (let offset = 0; offset < 5; offset++) {
      const date = addDays(start, offset)
      const { short } = WEEKDAYS[offset]
      await expect(admin.getByRole('button', { name: formatDayDate(date), exact: true }))
        .toHaveText(`${short.replace('.', '')} ${parseIsoDate(date).getDate()}`)
      const card = admin.getByRole('article').filter({
        has: admin.getByRole('heading').filter({ hasText: formatDayDate(date) }),
      })
      await expect(card).toHaveCSS('filter', date < week.today ? /grayscale\(1\)/ : 'none')
    }
  }
})

test('le site et les dates figurent au-dessus du titre du planning', async ({ scenario: { admin } }) => {
  const main = admin.getByRole('main')
  const title = main.getByRole('heading', { name: 'Planning de la semaine', level: 1 })
  const context = main.getByText(/^(Vairé|Les Essarts) — Semaine du /)
  const sidebar = admin.getByRole('complementary')
  const navigation = sidebar.getByRole('navigation', { name: 'Administration' })
  await expect(navigation.getByText('Administration', { exact: true })).toBeVisible()
  await navigation.getByRole('link', { name: 'À propos' }).click()
  await expect(main.getByRole('heading', { name: 'À propos', level: 1 })).toBeVisible()
  await expect(main.getByText('Administration', { exact: true })).toHaveCount(0)
  await navigation.getByRole('link', { name: 'Planning de la semaine' }).click()

  for (const width of [1440, 320]) {
    await admin.setViewportSize({ width, height: 900 })
    await expect(main.getByText('Administration', { exact: true })).toHaveCount(0)
    await expect(main.getByText('Planning de la semaine', { exact: true })).toHaveCount(1)
    await expect(context).toBeVisible()
    const contextBounds = await context.boundingBox()
    const titleBounds = await title.boundingBox()
    if (!contextBounds || !titleBounds) throw new Error('En-tête du planning invisible')
    expect(contextBounds.y + contextBounds.height).toBeLessThan(titleBounds.y)
  }
})

test('À propos affiche la version du serveur après une mise à jour', async ({ scenario: { admin } }) => {
  const response = await admin.request.get('/api/version')
  expect(response.ok()).toBe(true)
  const { version } = await response.json() as { version: string }

  await admin.goto('/admin/a-propos')
  const status = admin.getByRole('main').getByRole('status')
  await expect(status).toHaveText(`Version ${version}`)

  await admin.route('**/api/version', (route) => route.fulfill({ json: { version: '2.0.0' } }))
  await admin.reload()
  await expect(status).toHaveText('Version 2.0.0')
})

test('le planning confirme une actualisation réussie', async ({ scenario }) => {
  const { admin } = scenario
  const refresh = admin.getByRole('button', { name: 'Actualiser la semaine' })
  const confirmation = admin.getByText('Le planning a été actualisé.', { exact: true })
  await expect(refresh).toBeEnabled()
  await expect(confirmation).toHaveCount(0)

  await admin.route((url) => url.pathname === '/api/admin/week', (route) => route.fulfill({
    status: 503,
    json: { detail: 'Le planning est temporairement indisponible.' },
  }), { times: 1 })
  await refresh.click()
  await expect(admin.getByText('Le planning est temporairement indisponible.')).toBeVisible()
  await expect(confirmation).toHaveCount(0)

  await refresh.click()
  await expect(confirmation).toBeVisible()
})

test('les listes de bénévoles et d’administrateurs sont triées par prénom', async ({ scenario }) => {
  const { admin } = scenario
  for (const [first_name, last_name] of [['Zoé', 'Adam'], ['Élodie', 'Martin'], ['Anne', 'Zola']]) {
    const volunteer = await admin.request.post('/api/admin/volunteers', {
      data: { first_name, last_name },
    })
    expect(volunteer.status()).toBe(201)
    const administrator = await admin.request.post('/api/admin/auth/administrators', {
      data: {
        first_name, last_name, email: `${randomUUID()}@example.com`,
        password: randomUUID(), role: 'admin', gender: 'femme',
      },
    })
    expect(administrator.status()).toBe(201)
  }

  const names = ['Anne Zola', 'Élodie Martin', 'Zoé Adam']
  await admin.goto('/admin/benevoles')
  await expect(admin.getByText(/^(Anne Zola|Élodie Martin|Zoé Adam)$/)).toHaveText(names)

  await admin.goto('/admin/administrateurs')
  const role = ' · Administrateur'
  await expect(admin.getByText(/^(Anne Zola|Élodie Martin|Zoé Adam) · Administrateur$/))
    .toHaveText(names.map((name) => name + role))
})

test('la fermeture configurée borne des menus indépendants dans les deux cadrans', async ({
  scenario,
}) => {
  const { admin, volunteer, day } = scenario
  await admin.goto('/admin/horaires')
  const site = admin.getByLabel('Choisir un site')
  const url = '/api/admin/sites/vaire/opening-hours'
  await expect(site).toBeEnabled()
  if (await site.inputValue() !== 'vaire') {
    await Promise.all([
      admin.waitForResponse((response) =>
        new URL(response.url()).pathname === url && response.request().method() === 'GET',
      ),
      site.selectOption('vaire'),
    ])
  }
  const original = await admin.request.get(url)
  expect(original.ok()).toBe(true)
  const originalHours = await original.json() as OpeningHours[]

  try {
    await admin.getByLabel('de (reprise du mardi)', { exact: true }).fill('14:15')
    await admin.getByLabel('à (fermeture du mardi)', { exact: true }).fill('19:30')
    const [updated] = await Promise.all([
      admin.waitForResponse((response) =>
        new URL(response.url()).pathname === url && response.request().method() === 'PUT',
      ),
      admin.getByRole('button', { name: 'Enregistrer', exact: true }).click(),
    ])
    expect(updated.ok()).toBe(true)
    await reloadVolunteer(scenario)

    await day.getByRole('button', { name: 'Matin', exact: true }).click()
    const mainStart = day.getByRole('combobox', { name: 'de', exact: true })
    const mainEnd = day.getByRole('combobox', { name: 'à', exact: true })
    const morningOptions = await mainEnd.locator('option').allTextContents()
    expect(morningOptions.at(-1)).toBe('12:15')
    await mainStart.selectOption('10:00')
    await expect(mainEnd.locator('option')).toHaveText(morningOptions)
    await expect(mainEnd).toHaveValue('12:15')

    await day.getByRole('button', { name: 'Ajouter aussi l’après-midi' }).click()
    const secondSite = day.getByRole('combobox', { name: /^Site(?! de la journée)/ })
    const secondStart = day.getByRole('combobox', { name: 'de', exact: true }).last()
    const secondEnd = day.getByRole('combobox', { name: 'à', exact: true }).last()
    await expect(secondEnd).toHaveValue('18:00')
    await secondSite.selectOption('vaire')
    await expect(secondStart).toHaveValue('14:15')
    await expect(secondEnd).toHaveValue('19:30')
    const afternoonOptions = await secondEnd.locator('option').allTextContents()
    expect(afternoonOptions.at(-1)).toBe('19:30')
    await secondEnd.selectOption('14:30')
    await secondStart.selectOption('16:00')
    await expect(secondEnd.locator('option')).toHaveText(afternoonOptions)
    await expect(secondEnd).toHaveValue('14:30')
    await expect(secondEnd).toHaveAttribute('aria-invalid', 'true')

    await volunteer.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(volunteer.getByText('L’heure de fin doit être postérieure à l’heure de début.')).toHaveCount(2)
    await secondEnd.selectOption('19:30')
    await save(scenario)
    await reloadVolunteer(scenario)
    await expect(secondEnd).toHaveValue('19:30')

    const shortened = await admin.request.put(url, {
      data: { hours: originalHours.map((hours) => hours.weekday === 1 ? { ...hours, close: '17:30' } : hours) },
    })
    expect(shortened.ok()).toBe(true)
    await reloadVolunteer(scenario)
    await expect(secondEnd.getByRole('option', { name: '19:30 (hors horaires)' })).toBeDisabled()

    const otherDate = addDays(scenario.date, 1)
    const otherDay = await openVolunteerDay(volunteer, otherDate)
    await otherDay.getByRole('button', { name: 'Matin', exact: true }).click()
    await save(scenario)
    await reloadVolunteer(scenario)
    await expect(secondEnd).toHaveValue('19:30')
    await openVolunteerDay(volunteer, otherDate)
    await expect(otherDay.getByRole('button', { name: 'Matin', exact: true }))
      .toHaveAttribute('aria-pressed', 'true')
  } finally {
    const restored = await admin.request.put(url, { data: { hours: originalHours } })
    expect(restored.ok()).toBe(true)
  }
})

test('les horaires affichés et enregistrés suivent le site actif malgré une réponse tardive', async ({
  scenario: { admin },
}) => {
  const vaire = '/api/admin/sites/vaire/opening-hours'
  const essarts = '/api/admin/sites/les-essarts/opening-hours'
  const original = await admin.request.get(vaire)
  expect(original.ok()).toBe(true)
  const originalHours = await original.json() as OpeningHours[]
  const saturday = (hours: OpeningHours[]) => hours.find(({ weekday }) => weekday === 5)
  let release: () => void = () => undefined
  const waitForRelease = new Promise<void>((resolve) => {
    release = resolve
  })
  const essartsRoute = '**/api/admin/sites/les-essarts/opening-hours'

  try {
    const changed = await admin.request.put(vaire, {
      data: { hours: originalHours.map((hours) => hours.weekday === 5 ? { ...hours, close: '15:00' } : hours) },
    })
    expect(changed.ok()).toBe(true)
    await admin.goto('/admin/horaires')
    const site = admin.getByLabel('Choisir un site')
    const close = admin.getByLabel('à (fermeture du samedi)', { exact: true })
    const saveButton = admin.getByRole('button', { name: 'Enregistrer', exact: true })
    await site.selectOption('vaire')
    await expect(close).toHaveValue('15:00')

    await admin.route(essartsRoute, async (route) => {
      await waitForRelease
      await route.continue()
    })
    const matchesEssarts = (url: string, method: string) =>
      new URL(url).pathname === essarts && method === 'GET'
    const lateResponse = admin.waitForResponse((response) =>
      matchesEssarts(response.url(), response.request().method()))
    await Promise.all([
      admin.waitForRequest((request) => matchesEssarts(request.url(), request.method())),
      site.selectOption('les-essarts'),
    ])
    await expect(close).toHaveCount(0)
    await expect(saveButton).toBeDisabled()

    await site.selectOption('vaire')
    await expect(close).toHaveValue('15:00')
    release()
    await (await lateResponse).finished()
    await admin.evaluate(() => new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    await expect(site).toHaveValue('vaire')
    await expect(close).toHaveValue('15:00')

    await close.fill('17:30')
    const [saved] = await Promise.all([
      admin.waitForResponse((response) =>
        new URL(response.url()).pathname === vaire && response.request().method() === 'PUT'),
      saveButton.click(),
    ])
    expect(saved.ok()).toBe(true)
    const savedVaire = await admin.request.get(vaire)
    const savedEssarts = await admin.request.get(essarts)
    expect(saturday(await savedVaire.json())).toMatchObject({ close: '17:30' })
    expect(saturday(await savedEssarts.json())).toMatchObject({ close: '18:00' })
  } finally {
    release()
    await admin.unroute(essartsRoute)
    const restored = await admin.request.put(vaire, { data: { hours: originalHours } })
    expect(restored.ok()).toBe(true)
  }
})
