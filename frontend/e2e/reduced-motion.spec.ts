import { test, expect, type Page } from '@playwright/test'
import {
  lineFrame,
  makeLineSseBody,
  mockChatApis,
  mockLineStream,
  mockPodcastApis,
  stubMicrophone,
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

  test('a new chat line is reached without smooth scrolling', async ({ page }) => {
    await recordScrolling(page)
    await mockChatApis(page)
    await page.goto('/chat/1')
    await expect(page.getByText('¡Hola! ¿Cómo estás?')).toBeVisible()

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
