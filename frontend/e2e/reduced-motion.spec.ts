import { test, expect, type Page } from '@playwright/test'
import {
  GUIDED_SCRIPT,
  GUIDED_URLS,
  GuidedServer,
  holdRoute,
  lineFrame,
  makeLineSseBody,
  makeMessageSseBody,
  mockChatApis,
  mockGuidedApis,
  mockLineStream,
  mockMessages,
  mockPodcastApis,
  stubMicrophone,
  VERDICTS,
} from './fixtures'

declare global {
  interface Window {
    scrollBehaviors: (ScrollBehavior | undefined)[]
  }
}

const EPISODE_OPENING = {
  message_id: 901,
  host_id: 11,
  content: '¡Bienvenidos!',
  intent: 'open',
  invites_learner: true,
}

const animationNames = (page: Page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .filter((animation) => animation.playState === 'running')
      .map((animation) => (animation as CSSAnimation).animationName ?? 'transition')
  )

/** A request that is never answered, so its waiting state stays on screen. */
const neverAnswer = (page: Page, url: string) => page.route(url, () => {})

const recordScrolling = (page: Page) =>
  page.addInitScript(() => {
    window.scrollBehaviors = []
    Element.prototype.scrollIntoView = function (options) {
      window.scrollBehaviors.push((options as ScrollIntoViewOptions).behavior)
    }
  })

const scrollBehaviors = (page: Page) => page.evaluate(() => [...new Set(window.scrollBehaviors)])

test.describe('Reduced motion (012 FR-072)', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })

  test('nothing moves on Chat while recording', async ({ page }) => {
    await stubMicrophone(page)
    await mockChatApis(page)
    await page.goto('/chat/1')

    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByRole('button', { name: 'Stop recording' })).toBeVisible()

    expect(await animationNames(page)).toEqual([])
  })

  test('nothing moves on Chat while speech is transcribed', async ({ page }) => {
    await stubMicrophone(page)
    await mockChatApis(page)
    await neverAnswer(page, '/api/audio/transcribe')
    await page.goto('/chat/1')

    await page.getByRole('button', { name: 'Start recording' }).click()
    await page.getByRole('button', { name: 'Stop recording' }).click()
    await expect(page.getByRole('button', { name: 'Processing…' })).toBeVisible()

    expect(await animationNames(page)).toEqual([])
  })

  test('nothing moves on Chat while the opening line is awaited', async ({ page }) => {
    await mockChatApis(page)
    await neverAnswer(page, '/api/chat/1/open')
    await page.goto('/chat/1')
    await expect(page.getByRole('article', { name: 'AI response' })).toBeVisible()

    expect(await animationNames(page)).toEqual([])
  })

  test('a redone exchange is dimmed, and then gone, without motion', async ({ page }) => {
    await mockChatApis(page)
    await page.route('/api/conversations/1/messages', (route) =>
      route.fulfill({ json: mockMessages })
    )
    await page.route('/api/chat/1/message', (route) =>
      route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
        body: makeMessageSseBody(10, ['Muy bien.'], 11),
      })
    )
    await page.goto('/chat/1')

    await page.getByRole('button', { name: 'Redo' }).click()
    expect(await animationNames(page)).toEqual([])
    const dimmed = page.locator('.motion-dim')
    await expect(dimmed).toHaveCSS('opacity', '0.45')
    await page.getByRole('textbox', { name: 'Type a message' }).fill('Un té, por favor.')
    await page.getByRole('button', { name: 'Send message' }).click()

    await expect(page.getByText('Muy bien.')).toBeVisible()
    await expect(page.locator('.motion-fold')).toHaveCount(0)
    await expect(page.getByText(mockMessages[1].content)).toHaveCount(0)
    expect(await animationNames(page)).toEqual([])
  })

  test('a goal is shown, met and replaced without motion', async ({ page }) => {
    await mockGuidedApis(page, new GuidedServer().playTo(0))
    await page.goto(GUIDED_URLS.page)
    const card = page.getByRole('region', { name: 'Goal' })
    await expect(card).toContainText(GUIDED_SCRIPT[0].goal)
    expect(await animationNames(page)).toEqual([])
    const reply = await holdRoute(page, GUIDED_URLS.reply)
    await page.getByRole('textbox', { name: 'Type a message' }).fill('Dos billetes')
    await page.getByRole('button', { name: 'Send message' }).click()

    await expect(card).toContainText('Got it across')
    expect(await animationNames(page)).toEqual([])
    reply()
    await expect(card).toContainText(GUIDED_SCRIPT[1].goal)
    expect(await animationNames(page)).toEqual([])
  })

  test('what did not come across is underlined without motion', async ({ page }) => {
    const server = new GuidedServer().playTo(0)
    server.verdicts.push(VERDICTS.missed)
    await mockGuidedApis(page, server)
    await page.goto(GUIDED_URLS.page)
    await page.getByRole('textbox', { name: 'Type a message' }).fill('Quiero dos billetes')
    await page.keyboard.press('Enter')

    const mark = page.locator('mark')
    await expect(mark).toHaveCSS('text-decoration-line', 'underline')
    await expect(mark).toHaveCSS('text-decoration-style', 'wavy')
    await expect(mark).not.toHaveCSS('text-decoration-color', 'rgba(0, 0, 0, 0)')
    expect(await animationNames(page)).toEqual([])
  })

  test('a new chat line is reached without smooth scrolling', async ({ page }) => {
    await recordScrolling(page)
    await mockChatApis(page)
    await page.goto('/chat/1')
    await expect(page.getByText('¡Hola! ¿Cómo estás?')).toBeVisible()

    expect(await scrollBehaviors(page)).toEqual(['auto'])
  })

  test('the message that is redone is reached without smooth scrolling', async ({ page }) => {
    await recordScrolling(page)
    await mockGuidedApis(page, new GuidedServer().playTo(1))
    await page.goto(GUIDED_URLS.page)
    await page.getByRole('button', { name: 'Redo' }).click()
    await expect(page.locator('.motion-dim')).not.toHaveCount(0)

    expect(await scrollBehaviors(page)).toEqual(['auto'])
  })

  test('a new podcast line is reached without smooth scrolling', async ({ page }) => {
    await recordScrolling(page)
    await mockPodcastApis(page)
    await mockLineStream(page, 'next', [makeLineSseBody(lineFrame(EPISODE_OPENING, 'learner'))])
    await page.goto('/podcasts/episodes/57')
    await expect(page.getByText(EPISODE_OPENING.content)).toBeVisible()

    expect(await scrollBehaviors(page)).toEqual(['auto'])
  })
})

test.describe('Motion for everyone else', () => {
  test('the record button still pulses while recording', async ({ page }) => {
    await stubMicrophone(page)
    await mockChatApis(page)
    await page.goto('/chat/1')

    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByRole('button', { name: 'Stop recording' })).toBeVisible()

    expect(await animationNames(page)).toContain('pulse')
  })
})
