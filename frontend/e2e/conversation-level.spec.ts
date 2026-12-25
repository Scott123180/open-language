import { test, expect, type Page } from '@playwright/test'
import {
  chooseOption, mockChatApis, mockSettings, mockVoices } from './fixtures'

const CHAT_URL = '/chat/1'
const SETTINGS_URL = '/settings'
const ANNOUNCEMENT = 'Level set to Beginner. It applies from the next reply.'

type StoredSettings = typeof mockSettings

/** A `/api/settings` route that keeps what is PUT, and records every PUT body. */
async function statefulSettings(page: Page, initial: StoredSettings = mockSettings) {
  const state = { settings: { ...initial }, puts: [] as unknown[] }
  await page.route('/api/settings', (route) => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON()
      state.puts.push(body)
      state.settings = { ...state.settings, ...body }
    }
    return route.fulfill({ json: state.settings })
  })
  await page.route('/api/settings/voices', (route) => route.fulfill({ json: mockVoices }))
  return state
}

const levelControl = (page: Page) =>
  page.locator('header').getByRole('combobox', { name: 'Level' })

test.describe('Conversation level — chat header control', () => {
  test.beforeEach(async ({ page }) => {
    await mockChatApis(page)
  })

  test('changing the level sends only the level and announces when it applies', async ({
    page,
  }) => {
    const state = await statefulSettings(page)
    await page.goto(CHAT_URL)
    await expect(page.getByText('¡Hola! ¿Cómo estás?')).toBeVisible()

    await chooseOption(page, 'Level', 'Beginner (A1)')

    await expect(page.getByText(ANNOUNCEMENT)).toBeAttached()
    expect(state.puts).toEqual([{ conversation_level: 'beginner' }])
    await expect(levelControl(page)).toHaveText('Beginner (A1)')
  })

  test('the change keeps the learner in the conversation with its messages', async ({ page }) => {
    await statefulSettings(page)
    await page.goto(CHAT_URL)
    await expect(page.getByText('¡Hola! ¿Cómo estás?')).toBeVisible()

    await chooseOption(page, 'Level', 'Beginner (A1)')
    await expect(page.getByText(ANNOUNCEMENT)).toBeAttached()

    await expect(page).toHaveURL(CHAT_URL)
    await expect(page.getByText('¡Hola! ¿Cómo estás?')).toBeVisible()
  })

  test('the level can be changed from the keyboard in two steps', async ({ page }) => {
    const state = await statefulSettings(page)
    await page.goto(CHAT_URL)
    await expect(levelControl(page)).toHaveText('Natural')

    await levelControl(page).focus()
    await page.keyboard.press('Home')
    await page.keyboard.press('Enter')

    await expect(levelControl(page)).toHaveText('Beginner (A1)')
    await expect.poll(() => state.puts).toEqual([{ conversation_level: 'beginner' }])
  })

  test('a failed save reverts the control and shows an alert', async ({ page }) => {
    await page.route('/api/settings', (route) =>
      route.request().method() === 'PUT'
        ? route.fulfill({ status: 500, json: { detail: 'Internal error' } })
        : route.fulfill({ json: mockSettings })
    )
    await page.goto(CHAT_URL)
    await expect(levelControl(page)).toHaveText('Natural')

    await chooseOption(page, 'Level', 'Beginner (A1)')

    await expect(page.getByRole('alert')).toContainText(/level was not changed/i)
    await expect(levelControl(page)).toHaveText('Natural')
  })

  test('a change in the chat header shows on the Settings screen', async ({ page }) => {
    await statefulSettings(page)
    await page.goto(CHAT_URL)
    await chooseOption(page, 'Level', 'Beginner (A1)')
    await expect(page.getByText(ANNOUNCEMENT)).toBeAttached()

    await page.goto(SETTINGS_URL)

    await expect(page.getByRole('radio', { name: /^Beginner/ })).toBeChecked()
  })

  test('a level saved on Settings shows in the chat header', async ({ page }) => {
    await statefulSettings(page)
    await page.goto(SETTINGS_URL)
    await page.getByRole('radio', { name: /^Intermediate/ }).check()
    await page.getByRole('button', { name: /save/i }).click()
    await expect(page.getByRole('status')).toContainText('Settings saved.')

    await page.goto(CHAT_URL)

    await expect(levelControl(page)).toHaveText('Intermediate (B1)')
  })

  test('explains in the header when the level cannot be loaded', async ({ page }) => {
    await statefulSettings(page)
    await page.route('/api/settings/conversation-levels', (route) =>
      route.fulfill({ status: 500, json: { detail: 'Internal error' } })
    )
    await page.goto(CHAT_URL)

    await expect(page.locator('header').getByRole('alert')).toContainText(/could not be loaded/i)
    await expect(levelControl(page)).toHaveCount(0)
    await expect(page.getByText('¡Hola! ¿Cómo estás?')).toBeVisible()
  })

  test('on a 360 px screen the header is one row, and the level is in the bar under it', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    await statefulSettings(page, { ...mockSettings, conversation_level: 'intermediate' })
    await page.goto(CHAT_URL)
    const level = page.getByRole('combobox', { name: 'Level' })
    await expect(level).toHaveText('Intermediate (B1)')

    const header = page.locator('header')
    await expect(levelControl(page)).toHaveCount(0)
    expect((await header.boundingBox())!.height).toBeLessThanOrEqual(56)
    expect(await header.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    const [control, summary] = [
      (await level.boundingBox())!,
      (await page.getByRole('button', { name: 'Summary' }).boundingBox())!,
    ]
    expect(control.y).toBe(summary.y)
    expect(control.x).toBeGreaterThanOrEqual(0)
    expect(control.x + control.width).toBeLessThanOrEqual(summary.x)
  })

  test('on a 360 px screen the level can be changed, and a failure can be read', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    const state = await statefulSettings(page)
    await page.goto(CHAT_URL)
    await chooseOption(page, 'Level', 'Beginner (A1)')
    await expect(page.getByText(ANNOUNCEMENT)).toBeAttached()
    expect(state.puts).toEqual([{ conversation_level: 'beginner' }])

    await page.route('/api/settings/conversation-levels', (route) =>
      route.fulfill({ status: 500, json: { detail: 'Internal error' } })
    )
    await page.reload()

    const problem = page.getByRole('alert')
    await expect(problem).toContainText(/could not be loaded/i)
    await expect(problem).toBeInViewport({ ratio: 1 })
  })
})
