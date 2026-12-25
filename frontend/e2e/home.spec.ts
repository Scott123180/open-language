import { test, expect, type Page } from '@playwright/test'
import {
  mockChatApis,
  mockConversation,
  mockGuidedConversation,
  mockHomeApis,
  mockScenario,
  mockScenario2,
  mockSettings,
} from './fixtures'

test.describe('Home page', () => {
  test.beforeEach(async ({ page }) => {
    await mockHomeApis(page)
    await page.goto('/')
  })

  test('displays Open Language heading', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Open Language' })).toBeVisible()
  })

  test('shows loading state while fetching scenario', async ({ page }) => {
    // Delay scenario response to catch the loading state
    await page.route('/api/scenarios/current', async (route) => {
      await new Promise((r) => setTimeout(r, 200))
      await route.fulfill({ json: mockScenario })
    })
    await page.goto('/')
    await expect(page.getByText('Loading scenario…')).toBeVisible()
  })

  test('shows scenario card after loading', async ({ page }) => {
    await expect(page.getByText(mockScenario.title)).toBeVisible()
    await expect(page.getByText(mockScenario.description)).toBeVisible()
  })

  test('shows navigation links for Past Chats and Settings', async ({ page }) => {
    await expect(page.getByRole('link', { name: 'Past Chats' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toBeVisible()
  })

  test('navigates to History page via Past Chats link', async ({ page }) => {
    await page.route('/api/conversations', (route) =>
      route.fulfill({ json: [] }),
    )
    await page.getByRole('link', { name: 'Past Chats' }).click()
    await expect(page).toHaveURL('/history')
    await expect(page.getByRole('heading', { name: 'Past Chats' })).toBeVisible()
  })

  test('navigates to Settings page via Settings link', async ({ page }) => {
    await page.route('/api/settings', (route) =>
      route.fulfill({
        json: {
          llm_model: 'llama3.1',
          target_language: 'es',
          native_language: 'en',
          tts_voice: 'en_US-ryan-high',
          suggestion_count: 3,
          updated_at: '2026-03-20T10:00:00Z',
        },
      }),
    )
    await page.getByRole('link', { name: 'Settings', exact: true }).click()
    await expect(page).toHaveURL('/settings')
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  })

  test('refresh button loads next scenario', async ({ page }) => {
    await expect(page.getByText(mockScenario.title)).toBeVisible()
    await page.getByRole('button', { name: /refresh/i }).click()
    await expect(page.getByText(mockScenario2.title)).toBeVisible()
    await expect(page.getByText(mockScenario2.description)).toBeVisible()
  })

  test('shows error banner when scenario API fails', async ({ page }) => {
    await page.route('/api/scenarios/current', (route) =>
      route.fulfill({ status: 500, json: { detail: 'Server error' } }),
    )
    await page.goto('/')
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByRole('alert')).toContainText('Server error')
  })

  test('dismisses error banner on click', async ({ page }) => {
    await page.route('/api/scenarios/current', (route) =>
      route.fulfill({ status: 500, json: { detail: 'Server error' } }),
    )
    await page.goto('/')
    await expect(page.getByRole('alert')).toBeVisible()
    await page.getByRole('button', { name: /dismiss/i }).click()
    await expect(page.getByRole('alert')).not.toBeVisible()
  })

  test('start chat button navigates to chat page', async ({ page }) => {
    await page.route('/api/settings', (route) =>
      route.fulfill({ json: { llm_model: 'llama3.1', target_language: 'es', native_language: 'en', tts_voice: '', suggestion_count: 3, updated_at: '' } }),
    )
    await page.route('/api/conversations/1', (route) =>
      route.fulfill({ json: mockConversation }),
    )
    await page.route('/api/chat/1/open', (route) =>
      route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
        body: 'data: {"done":true,"message_id":1,"full_content":"Hola"}\n\n',
      }),
    )
    await page.route('/api/audio/tts/**', (route) =>
      route.fulfill({ status: 200, body: '' }),
    )

    await expect(page.getByText(mockScenario.title)).toBeVisible()
    await page.getByRole('button', { name: /start chat/i }).click()
    await expect(page).toHaveURL(`/chat/${mockConversation.id}`)
  })

  test('shows error banner when start chat fails', async ({ page }) => {
    await page.route('/api/conversations', (route) =>
      route.fulfill({ status: 500, json: { detail: 'Could not create conversation' } }),
    )
    await expect(page.getByText(mockScenario.title)).toBeVisible()
    await page.getByRole('button', { name: /start chat/i }).click()
    await expect(page.getByRole('alert')).toContainText('Could not create conversation')
  })

  test('custom prompt section is collapsed by default', async ({ page }) => {
    await expect(page.locator('#custom-prompt')).not.toBeVisible()
  })

  test('expands custom prompt section on button click', async ({ page }) => {
    await page.getByRole('button', { name: /write your own scenario/i }).click()
    await expect(page.locator('#custom-prompt')).toBeVisible()
  })

  test('collapses custom prompt section on second click', async ({ page }) => {
    const toggle = page.getByRole('button', { name: /write your own scenario/i })
    await toggle.click()
    await expect(page.locator('#custom-prompt')).toBeVisible()
    await toggle.click()
    await expect(page.locator('#custom-prompt')).not.toBeVisible()
  })

  test('custom chat start button is disabled when prompt is empty', async ({ page }) => {
    await page.getByRole('button', { name: /write your own scenario/i }).click()
    const startButton = page.getByRole('button', { name: /start chat/i }).last()
    await expect(startButton).toBeDisabled()
  })

  test('custom chat start navigates to chat page', async ({ page }) => {
    await page.route('/api/settings', (route) =>
      route.fulfill({ json: { llm_model: 'llama3.1', target_language: 'es', native_language: 'en', tts_voice: '', suggestion_count: 3, updated_at: '' } }),
    )
    await page.route('/api/conversations/1', (route) =>
      route.fulfill({ json: mockConversation }),
    )
    await page.route('/api/chat/1/open', (route) =>
      route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
        body: 'data: {"done":true,"message_id":1,"full_content":"Hola"}\n\n',
      }),
    )
    await page.route('/api/audio/tts/**', (route) =>
      route.fulfill({ status: 200, body: '' }),
    )

    await page.getByRole('button', { name: /write your own scenario/i }).click()
    await page.locator('#custom-prompt').fill(
      'You are a taxi driver who only speaks Spanish.',
    )
    await page.getByRole('button', { name: /start chat/i }).last().click()
    await expect(page).toHaveURL(`/chat/${mockConversation.id}`)
  })

  test('refresh button shows error banner on API failure', async ({ page }) => {
    await expect(page.getByText(mockScenario.title)).toBeVisible()
    await page.route('/api/scenarios/next**', (route) =>
      route.fulfill({ status: 500, json: { detail: 'Failed to refresh' } }),
    )
    await page.getByRole('button', { name: /refresh/i }).click()
    await expect(page.getByRole('alert')).toContainText('Failed to refresh')
  })
})

test.describe('Home page — practice language (006)', () => {
  test('names the practice language and links to Settings to change it', async ({ page }) => {
    await mockHomeApis(page)
    await page.route('/api/settings', (route) =>
      route.fulfill({ json: { ...mockSettings, target_language: 'de' } }),
    )
    await page.goto('/')

    const note = page.getByText('Practising German')
    await expect(note).toBeVisible()
    await expect(note.locator('strong')).toHaveText('German')

    await page.getByRole('link', { name: 'Change in Settings' }).click()
    await expect(page).toHaveURL(/\/settings$/)
  })
})

test.describe('Home page — podcasts (007)', () => {
  test('the Podcasts pill leads to the Podcasts screen', async ({ page }) => {
    await mockHomeApis(page)
    await page.route('/api/podcasts/catalog', (route) => route.fulfill({ json: { shows: [], personalities: [] } }))
    await page.goto('/')

    await page.getByRole('link', { name: 'Podcasts' }).click()

    await expect(page).toHaveURL(/\/podcasts$/)
  })
})

const PHONE = { width: 360, height: 640 }
const guidedButton = (page: Page) => page.getByRole('button', { name: 'Guided practice' })
const startButton = (page: Page) => page.getByRole('button', { name: 'Start Chat' })
const backgroundOf = (page: Page, name: string) =>
  page.getByRole('button', { name }).evaluate((button) => getComputedStyle(button).backgroundColor)

/** Records what is created, and opens the screen of a guided chat that never gets going. */
async function mockCreation(page: Page) {
  const created: unknown[] = []
  await page.route('/api/conversations', (route) => {
    created.push(route.request().postDataJSON())
    return route.fulfill({ json: mockGuidedConversation })
  })
  await page.route(`/api/conversations/${mockGuidedConversation.id}`, (route) =>
    route.fulfill({ json: mockGuidedConversation }),
  )
  await page.route('/api/guided/**', () => {})
  return created
}

/** No box around the text ends before the text does. */
const isUncut = (element: Element) => {
  const { right } = element.getBoundingClientRect()
  for (let around = element.parentElement; around?.closest('header'); around = around.parentElement) {
    if (around.getBoundingClientRect().right < right - 0.5) return false
  }
  return true
}

for (const level of ['natural', 'intermediate']) {
  test(`a guided chat says its language and "Guided" in its header on a small phone, at ${level} (012)`, async ({ page }) => {
    await page.setViewportSize(PHONE)
    await mockChatApis(page)
    await page.route('/api/settings', (route) =>
      route.fulfill({ json: { ...mockSettings, conversation_level: level } }),
    )
    await mockCreation(page)
    await page.goto(`/chat/${mockGuidedConversation.id}`)
    const levelControl = page.getByRole('combobox')
    await expect(levelControl).toBeVisible()

    const word = await page.locator('header').getByText('Guided').boundingBox()
    const control = await levelControl.boundingBox()
    const isBeside = word!.x + word!.width <= control!.x
    const isAbove = word!.y + word!.height <= control!.y
    expect(isBeside || isAbove).toBe(true)
    const language = page.locator('header').getByText('Spanish', { exact: true })
    expect(await language.evaluate(isUncut)).toBe(true)
  })
}

test.describe('Home page — guided practice (012)', () => {
  test.beforeEach(async ({ page }) => {
    await mockHomeApis(page)
    await page.goto('/')
    await expect(page.getByText(mockScenario.title)).toBeVisible()
  })

  test('the scenario card offers both ways to practise, and only Start Chat is filled', async ({ page }) => {
    await expect(guidedButton(page)).toBeVisible()
    await expect(page.getByText('Guided practice tells you what to say. You work out how.')).toBeVisible()

    const primary = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('i'))
      probe.style.color = 'var(--color-primary)'
      return getComputedStyle(probe).color
    })
    expect(await backgroundOf(page, 'Start Chat')).toBe(primary)
    expect(await backgroundOf(page, 'Guided practice')).not.toBe(primary)
    expect(await backgroundOf(page, 'Refresh scenario')).not.toBe(primary)
  })

  test('Refresh stands above the card', async ({ page }) => {
    const refresh = await page.getByRole('button', { name: /refresh/i }).boundingBox()
    const title = await page.getByRole('heading', { name: mockScenario.title }).boundingBox()

    expect(refresh!.y + refresh!.height).toBeLessThan(title!.y)
  })

  test('one press starts a guided practice', async ({ page }) => {
    const created = await mockCreation(page)

    await guidedButton(page).click()

    await expect(page).toHaveURL(`/chat/${mockGuidedConversation.id}`)
    expect(created).toEqual([{ scenario_id: mockScenario.id, is_guided: true }])
  })

  test('a custom scenario offers the same two choices', async ({ page }) => {
    const created = await mockCreation(page)
    await page.getByRole('button', { name: /write your own scenario/i }).click()
    await expect(startButton(page)).toHaveCount(2)
    await expect(guidedButton(page).last()).toBeDisabled()

    await page.locator('#custom-prompt').fill('You are a taxi driver.')
    await guidedButton(page).last().click()

    await expect(page).toHaveURL(`/chat/${mockGuidedConversation.id}`)
    expect(created).toEqual([{ custom_prompt: 'You are a taxi driver.', is_guided: true }])
  })

  test('both choices fit on a small phone', async ({ page }) => {
    await page.setViewportSize(PHONE)

    const [guided, start] = [await guidedButton(page).boundingBox(), await startButton(page).boundingBox()]
    expect(guided!.y).toBe(start!.y)
    expect(guided!.height).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(PHONE.width)
  })
})
