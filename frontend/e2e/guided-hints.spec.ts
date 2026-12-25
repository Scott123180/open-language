import { test, expect, type Page } from '@playwright/test'
import {
  contrastRatio,
  GUIDED_SCRIPT,
  GUIDED_URLS,
  GuidedServer,
  mockChatApis,
  mockGuidedApis,
  mockPracticeLanguages,
  mockPracticeLanguagesApi,
  mockTranscription,
  recordSpeech,
  silentWav,
  stubMicrophone,
} from './fixtures'

const PHONE = { width: 360, height: 640 }
const TEXT_CONTRAST = 4.5
const HINT_FAILED = 'The hint could not be loaded. Please try again.'
const STEPS = ['Hint', 'Next hint: how it starts', 'Next hint: full phrase']
const WORDS = [
  { word: 'quiero', meaning: 'I want' },
  { word: 'dos billetes', meaning: 'two tickets' },
  { word: 'mañana por la mañana', meaning: 'tomorrow morning' },
]
const START = 'Quiero dos billetes…'
const PHRASE = 'Quiero dos billetes a Sevilla para mañana por la mañana.'
const HINTS_URL = /\/api\/guided\/4\/goals\/(\d+)\/hints$/
const SPEECH_URL = /\/api\/guided\/4\/goals\/(\d+)\/speech$/

const card = (page: Page) => page.getByRole('region', { name: 'Goal' })
const hints = (page: Page) => card(page).getByRole('group', { name: 'Hints' })
const box = (page: Page) => page.getByRole('textbox', { name: 'Type a message' })
const send = (page: Page) => page.getByRole('button', { name: 'Send message' })
const step = (page: Page, number: 0 | 1 | 2) =>
  card(page).getByRole('button', { name: STEPS[number], exact: true })
const listenButton = (page: Page) => card(page).getByRole('button', { name: 'Listen' })
const saidAloud = (page: Page) => page.locator('main > [aria-live="polite"]')

const giveHints = (server: GuidedServer, opened: number) => {
  const goal = server.goals[server.goals.length - 1]
  goal.hints_opened = Math.max(goal.hints_opened, opened)
  goal.hints = {
    words: WORDS,
    start: goal.hints_opened > 1 ? START : null,
    phrase: goal.hints_opened > 2 ? PHRASE : null,
  }
}

/** Opens a chat at its second goal, so that there is something to scroll, with hints to ask for. */
async function openChat(page: Page, { opened = 0, turns = 1 } = {}) {
  const server = new GuidedServer().playTo(turns)
  if (opened) giveHints(server, opened)
  await mockGuidedApis(page, server)
  await page.route(HINTS_URL, (route) => {
    giveHints(server, route.request().postDataJSON().opened)
    return route.fulfill({ json: server.state() })
  })
  await page.goto(GUIDED_URLS.page)
  await expect(card(page)).toContainText(GUIDED_SCRIPT[turns].goal)
  return server
}

async function openAllHints(page: Page) {
  for (const number of [0, 1, 2] as const) await step(page, number).click()
  await expect(hints(page)).toContainText(PHRASE)
}

test.describe('Hints — three steps (012 FR-046 to FR-049)', () => {
  test('key words, then how it starts, then the full phrase', async ({ page }) => {
    await openChat(page)
    await expect(hints(page)).toHaveCount(0)

    await step(page, 0).click()
    await expect(hints(page).getByRole('term')).toHaveText(WORDS.map(({ word }) => word))
    await expect(hints(page).getByRole('definition')).toHaveText(WORDS.map(({ meaning }) => meaning))
    await expect(hints(page)).not.toContainText('It could start:')

    await step(page, 1).click()
    await expect(hints(page)).toContainText(`It could start: ${START}`)
    await expect(hints(page)).toContainText('two tickets')
    await expect(hints(page)).not.toContainText('One way to say it')

    await step(page, 2).click()
    await expect(hints(page)).toContainText(`One way to say it${PHRASE}`)
    await expect(hints(page)).toContainText(START)
    await expect(card(page).getByRole('button')).toHaveText(['Listen', 'Something else'])
    await expect(box(page)).toHaveValue('')
  })

  test('the next goal starts without help', async ({ page }) => {
    await openChat(page)
    await openAllHints(page)

    await box(page).fill(PHRASE)
    await send(page).click()

    await expect(card(page)).toContainText(GUIDED_SCRIPT[2].goal)
    await expect(hints(page)).toHaveCount(0)
    await expect(step(page, 0)).toBeVisible()
  })

  test('a reload keeps what was opened (FR-067)', async ({ page }) => {
    await openChat(page)
    await step(page, 0).click()
    await step(page, 1).click()
    await expect(hints(page)).toContainText(START)

    await page.reload()

    await expect(hints(page)).toContainText(START)
    await expect(step(page, 2)).toBeVisible()
  })
})

test.describe('Hints — the learner can still answer (FR-040; G2.3)', () => {
  test('by typing, while a hint is made', async ({ page }) => {
    const server = await openChat(page)
    await page.route(HINTS_URL, () => {})
    await step(page, 0).click()
    await expect(card(page)).toContainText('Preparing a hint…')

    await box(page).fill('Sí, junto a la ventana')
    await send(page).click()

    await expect(card(page)).toContainText(GUIDED_SCRIPT[2].goal)
    await expect(card(page)).not.toContainText('Preparing a hint…')
    expect(server.attempts).toMatchObject([{ content: 'Sí, junto a la ventana' }])
  })

  test('by voice, with every hint open and in sight', async ({ page }) => {
    await stubMicrophone(page)
    await mockTranscription(page, PHRASE)
    const server = await openChat(page, { opened: 3 })

    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByRole('button', { name: 'Stop recording' })).toBeVisible()
    await expect(hints(page).getByText(PHRASE)).toBeInViewport()
    await page.getByRole('button', { name: 'Stop recording' }).click()
    await expect(box(page)).toHaveValue(PHRASE)
    await expect(hints(page)).toContainText(PHRASE)
    await send(page).click()

    await expect(card(page)).toContainText(GUIDED_SCRIPT[2].goal)
    expect(server.attempts).toMatchObject([{ content: PHRASE, input_source: 'voice' }])
  })
})

test.describe('Hints — Listen (FR-050; G4.2)', () => {
  test('reads the full phrase aloud, each time it is pressed', async ({ page }) => {
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = async function () {
        const { dataset } = document.documentElement
        dataset.played = `${dataset.played ?? ''} ${new URL(this.src).pathname}`
      }
    })
    const played = async () => ((await page.locator('html').getAttribute('data-played')) ?? '').trim()
    const server = await openChat(page, { opened: 3 })
    const speech = `/api/guided/4/goals/${server.goals[1].id}/speech`

    await listenButton(page).click()
    await expect.poll(played).toBe(speech)
    await listenButton(page).click()

    await expect.poll(played).toBe(`${speech} ${speech}`)
  })

  test('asks the server for the speech', async ({ page }) => {
    await openChat(page, { opened: 3 })
    await page.route(SPEECH_URL, (route) =>
      route.fulfill({ contentType: 'audio/wav', body: silentWav() }),
    )

    const asked = page.waitForRequest(SPEECH_URL)
    await listenButton(page).click()

    await asked
  })

  test('without the voice there is a notice, no Listen, and practice goes on', async ({ page }) => {
    const notice = 'The Spanish voice is not installed. Run ./run.sh --setup to install it.'
    const silent = { is_voice_installed: false, voice_unavailable_message: notice }
    const languages = mockPracticeLanguages.map((language) => ({ ...language, ...silent }))
    const server = new GuidedServer().playTo(1)
    giveHints(server, 3)
    await mockGuidedApis(page, server)
    await mockPracticeLanguagesApi(page, languages)
    await page.goto(GUIDED_URLS.page)

    await expect(page.getByText(notice)).toBeVisible()
    await expect(hints(page)).toContainText(PHRASE)
    await expect(listenButton(page)).toHaveCount(0)
    await expect(box(page)).toBeEnabled()
  })
})

test.describe('Hints — Listen while recording (review of 5B)', () => {
  const fakePlayer = () => {
    HTMLMediaElement.prototype.play = async function () {
      this.dispatchEvent(new Event('play'))
      document.documentElement.dataset.sound = 'on'
    }
    HTMLMediaElement.prototype.pause = function () {
      document.documentElement.dataset.sound = 'off'
    }
  }

  test('a recording stops the phrase, which cannot be started again meanwhile', async ({ page }) => {
    await stubMicrophone(page)
    await page.addInitScript(fakePlayer)
    await openChat(page, { opened: 3 })
    await listenButton(page).click()
    await expect(page.locator('html')).toHaveAttribute('data-sound', 'on')

    await page.getByRole('button', { name: 'Start recording' }).click()

    await expect(page.locator('html')).toHaveAttribute('data-sound', 'off')
    await expect(listenButton(page)).toBeDisabled()
    await page.getByRole('button', { name: 'Stop recording' }).click()
    await expect(listenButton(page)).toBeEnabled()
  })

  test('a recording in a role-play stops the line that is replayed', async ({ page }) => {
    await stubMicrophone(page)
    await page.addInitScript(fakePlayer)
    await mockChatApis(page)
    await page.goto('/chat/1')
    await page.getByRole('button', { name: 'Replay' }).first().click()
    await expect(page.locator('html')).toHaveAttribute('data-sound', 'on')

    await page.getByRole('button', { name: 'Start recording' }).click()

    await expect(page.locator('html')).toHaveAttribute('data-sound', 'off')
  })
})

test.describe('Hints — when one cannot be loaded (FR-041, FR-051)', () => {
  test('a plain message, the same goal, and Hint again', async ({ page }) => {
    await openChat(page)
    const detail = 'Ollama is not running. Start it and try again.'
    let isDown = true
    await page.route(HINTS_URL, (route) =>
      isDown ? route.fulfill({ status: 503, json: { detail } }) : route.fallback(),
    )

    await step(page, 0).click()
    await expect(card(page)).toContainText(`${HINT_FAILED} ${detail}`)
    await expect(card(page)).toContainText(GUIDED_SCRIPT[1].goal)
    await expect(step(page, 0)).toBeFocused()
    await expect(box(page)).toBeEnabled()

    isDown = false
    await step(page, 0).click()
    await expect(hints(page)).toContainText('two tickets')
    await expect(card(page)).not.toContainText(HINT_FAILED)
  })

  test('a hint that was opened, but whose answer was lost, is shown', async ({ page }) => {
    const server = await openChat(page)
    await page.route(HINTS_URL, (route) => {
      giveHints(server, 1)
      return route.abort()
    })

    await step(page, 0).click()

    await expect(hints(page)).toContainText('two tickets')
    await expect(card(page)).not.toContainText(HINT_FAILED)
  })
})

test.describe('Hints — keyboard, announcements and the dark theme (FR-072, FR-073)', () => {
  test('with the keyboard: focus stays on the button, and then goes to the card', async ({ page }) => {
    await openChat(page)
    await step(page, 0).focus()

    await page.keyboard.press('Enter')
    await expect(step(page, 1)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(step(page, 2)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(card(page)).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(hints(page)).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(listenButton(page)).toBeFocused()
  })

  test('announces the wait, and each new hint', async ({ page }) => {
    await openChat(page)
    let release: () => void = () => {}
    const released = new Promise<void>((resolve) => (release = resolve))
    await page.route(HINTS_URL, async (route) => {
      await released
      await route.fallback()
    })

    await step(page, 0).click()
    await expect(saidAloud(page)).toHaveText('Preparing a hint…')
    release()
    await expect(saidAloud(page)).toContainText('dos billetes: two tickets.')
    await step(page, 1).click()
    await expect(saidAloud(page)).toHaveText(`It could start: ${START}`)
    await step(page, 2).click()
    await expect(saidAloud(page)).toHaveText(`One way to say it: ${PHRASE}`)
  })

  test('every hint can be read in the dark', async ({ page }) => {
    await openChat(page, { opened: 3 })
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))

    const behind = await card(page).evaluate((element) => getComputedStyle(element).backgroundColor)
    for (const text of ['dos billetes', 'two tickets', START, 'One way to say it', PHRASE, 'Listen']) {
      const shown = hints(page).getByText(text, { exact: true })
      const color = await shown.evaluate((element) => getComputedStyle(element).color)
      expect(contrastRatio(color, behind)).toBeGreaterThanOrEqual(TEXT_CONTRAST)
    }
  })
})

test.describe('Hints — room and motion (FR-034, FR-071; G2.M)', () => {
  test('on a small phone with every hint open, the goal and the box stay in sight', async ({ page }) => {
    await page.setViewportSize(PHONE)
    await openChat(page)
    await openAllHints(page)

    for (const shown of [card(page).getByText(GUIDED_SCRIPT[1].goal), box(page), send(page)]) {
      await expect(shown).toBeInViewport({ ratio: 1 })
    }
    // The newest hint was scrolled into sight, inside the hints.
    await expect(listenButton(page)).toBeInViewport({ ratio: 1 })
    const [first, area] = [hints(page).getByText('quiero', { exact: true }), hints(page)]
    await area.evaluate((element) => element.scrollTo(0, 0))
    await expect(first).toBeInViewport({ ratio: 1 })
    const size = await page.evaluate(() => {
      const { scrollWidth, scrollHeight } = document.documentElement
      return { width: scrollWidth, height: scrollHeight }
    })
    expect(size).toEqual(PHONE)
  })

  test('the goal can be read on a small phone, whatever else is open (review of 5B)', async ({ page }) => {
    await page.setViewportSize(PHONE)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await stubMicrophone(page)
    await openChat(page, { opened: 3 })
    await mockTranscription(page, 'Quiero', 0.2)
    await page.route(GUIDED_URLS.attempts, (route) => route.abort())
    await recordSpeech(page)
    await expect(page.locator('footer')).toContainText('This may have been misheard.')
    await send(page).click()
    await expect(page.getByRole('alert')).toContainText('Your message was not sent.')
    await page.getByRole('button', { name: 'Open expression helper' }).click()

    const goal = card(page).getByText(GUIDED_SCRIPT[1].goal)
    await expect(goal).toBeInViewport({ ratio: 1 })
    const [text, around] = [(await goal.boundingBox())!, (await card(page).boundingBox())!]
    expect(text.y).toBeGreaterThanOrEqual(around.y)
    expect(text.y + text.height).toBeLessThanOrEqual(around.y + around.height)
    // Nothing of the card is drawn outside it, and the box is still there.
    const isKept = await card(page).evaluate((element) => {
      const { overflowY } = getComputedStyle(element)
      return overflowY === 'auto' || element.scrollHeight <= element.clientHeight
    })
    expect(isKept).toBe(true)
    await expect(box(page)).toBeInViewport({ ratio: 1 })
    await expect(send(page)).toBeInViewport({ ratio: 1 })
  })

  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test(`a hint opens ${reducedMotion === 'reduce' ? 'without' : 'with'} motion`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion })
      await page.addInitScript(() => {
        document.addEventListener('animationstart', ({ animationName }) => {
          document.documentElement.dataset.motion = animationName
        })
      })
      await openChat(page)
      const lastMotion = () => page.locator('html').getAttribute('data-motion')

      await step(page, 0).click()
      await expect(hints(page)).toBeVisible()

      if (reducedMotion === 'reduce') expect(await lastMotion()).toBeNull()
      else await expect.poll(lastMotion).toBe('motion-open')
    })
  }
})
