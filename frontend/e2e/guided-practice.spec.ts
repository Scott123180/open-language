import { test, expect, type Page } from '@playwright/test'
import {
  contrastRatio,
  failRoute,
  GUIDED_CHANGED,
  GUIDED_OTHER_GOALS,
  GUIDED_SCRIPT,
  GUIDED_URLS,
  GuidedServer,
  holdRoute,
  leavePage,
  mockGuidedApis,
  mockGuidedConversation,
  mockHomeApis,
  mockTranscription,
  recordSpeech,
  stubMicrophone,
  VERDICTS,
} from './fixtures'

test.afterEach(({ page }) => leavePage(page))

const PHONE = { width: 360, height: 640 }
const TEXT_CONTRAST = 4.5
const GOAL_FAILED = 'Your next goal could not be loaded. The conversation is saved.'
const [FIRST, SECOND] = GUIDED_SCRIPT

const card = (page: Page) => page.getByRole('region', { name: 'Goal' })
const box = (page: Page) => page.getByRole('textbox', { name: 'Type a message' })
const send = (page: Page) => page.getByRole('button', { name: 'Send message' })
const retry = (page: Page) => page.getByRole('button', { name: 'Retry' })
const chat = (page: Page) => page.getByRole('region', { name: 'Chat messages' })
const got = (page: Page) => chat(page).getByText('Got it across')
const saidAloud = (page: Page) => page.locator('main > [aria-live="polite"]')

/** Opens a chat in which the learner has answered `turns` goals. */
async function openAfter(page: Page, turns: number) {
  const server = await mockGuidedApis(page, new GuidedServer().playTo(turns))
  await page.goto(GUIDED_URLS.page)
  await expect(card(page)).toContainText(GUIDED_SCRIPT[turns].goal)
  return server
}

async function answer(page: Page, words: string) {
  await box(page).fill(words)
  await send(page).click()
}

/** Every text that the live region has had, in order. */
const listen = (page: Page) =>
  page.addInitScript(() => {
    const heard: string[] = []
    Object.assign(window, { heard })
    new MutationObserver(() => {
      const text = document.querySelector('main > [aria-live="polite"]')?.textContent
      if (text && text !== heard[heard.length - 1]) heard.push(text)
    }).observe(document, { childList: true, subtree: true, characterData: true })
  })
const heardBy = (page: Page) => page.evaluate(() => (window as unknown as { heard: string[] }).heard)

test.describe('Guided practice — from Home to the next goal (012 US3)', () => {
  const startFrom = async (page: Page) => {
    await mockHomeApis(page)
    await mockGuidedApis(page)
    await page.route('/api/conversations', (route) => route.fulfill({ json: mockGuidedConversation }))
    await page.goto('/')
  }

  test('one press brings the first goal (H1.1, G1.1, SC-006)', async ({ page }) => {
    await startFrom(page)

    await page.getByRole('button', { name: 'Guided practice' }).click()

    await expect(page.getByText(FIRST.line)).toBeVisible()
    await expect(card(page)).toContainText(`You want to say${FIRST.goal}`)
    await expect(card(page)).toHaveCount(1)
    await expect(box(page)).toBeEnabled()
  })

  test('a custom scenario brings a goal too (H1.3)', async ({ page }) => {
    await startFrom(page)
    await page.getByRole('button', { name: /write your own scenario/i }).click()
    await page.locator('#custom-prompt').fill('You are a taxi driver.')

    await page.getByRole('button', { name: 'Guided practice' }).last().click()

    await expect(card(page)).toContainText(FIRST.goal)
  })

  test('no help and no suggested responses are shown unasked (G1.3, G1.5, FR-039)', async ({ page }) => {
    let suggestionsAsked = 0
    await page.route('/api/chat/*/suggest**', (route) => {
      suggestionsAsked += 1
      return route.fulfill({ json: { suggestions: ['Quiero dos billetes.'] } })
    })
    await openAfter(page, 1)

    await expect(page.getByText(/suggest/i)).toHaveCount(0)
    await expect(card(page)).toHaveText(new RegExp(`^You want to say${SECOND.goal}`))
    await expect(card(page).getByRole('listitem')).toHaveCount(0)
    expect(suggestionsAsked).toBe(0)
  })

  test('the reply comes, and then the next goal, without a press (G10.1, G10.2, G11.1, G11.2)', async ({ page }) => {
    const server = await openAfter(page, 0)
    const speak = await holdRoute(page, GUIDED_URLS.reply)
    const bringGoal = await holdRoute(page, GUIDED_URLS.goal)

    await answer(page, 'Quiero dos billetes')

    await expect(card(page)).toContainText('Got it across')
    await expect(card(page)).toContainText(FIRST.goal)
    await expect(got(page)).toBeVisible()
    await expect(box(page)).toBeDisabled()
    speak()
    await expect(chat(page)).toContainText(SECOND.line)
    await expect(card(page)).toHaveText('Preparing your next goal…')
    bringGoal()
    await expect(card(page)).toContainText(SECOND.goal)
    await expect(box(page)).toBeFocused()
    expect(server.attempts).toMatchObject([{ content: 'Quiero dos billetes', round: 2, input_source: 'keyboard' }])
  })

  test('five goals can be answered in one chat', async ({ page }) => {
    const server = await openAfter(page, 0)

    for (const [turn, { goal }] of GUIDED_SCRIPT.slice(0, 5).entries()) {
      await expect(card(page)).toContainText(goal)
      await answer(page, `Respuesta ${turn + 1}`)
    }

    await expect(card(page)).toContainText(GUIDED_SCRIPT[5].goal)
    await expect(got(page)).toHaveCount(5)
    expect(server.attempts).toHaveLength(5)
  })

  test('a goal can be answered by voice', async ({ page }) => {
    await stubMicrophone(page)
    await mockTranscription(page, 'Quiero dos billetes')
    const server = await openAfter(page, 0)

    await recordSpeech(page)
    await expect(box(page)).toHaveValue('Quiero dos billetes')
    await send(page).click()

    await expect(card(page)).toContainText(SECOND.goal)
    expect(server.attempts).toMatchObject([{ input_source: 'voice', is_reviewed: true }])
  })
})

test.describe('Guided practice — the card stays in sight (FR-034)', () => {
  // The card is measured, so it must not be on its way.
  test.use({ contextOptions: { reducedMotion: 'reduce' } })

  test('while the chat scrolls (G1.2)', async ({ page }) => {
    await openAfter(page, 5)
    const before = await card(page).boundingBox()

    await chat(page).evaluate((element) => element.scrollTo(0, 0))

    await expect(page.getByText(FIRST.line)).toBeInViewport()
    expect(await card(page).boundingBox()).toEqual(before)
    const boxTop = (await box(page).boundingBox())!.y
    expect(before!.y + before!.height).toBeLessThanOrEqual(boxTop)
  })

  test('while recording (G5.1)', async ({ page }) => {
    await stubMicrophone(page)
    await openAfter(page, 0)

    await page.getByRole('button', { name: 'Start recording' }).click()

    await expect(page.getByRole('button', { name: 'Stop recording' })).toBeVisible()
    await expect(card(page).getByText(FIRST.goal)).toBeInViewport({ ratio: 1 })
  })

  test('on a small phone, with the box and the newest line', async ({ page }) => {
    await page.setViewportSize(PHONE)
    await openAfter(page, 1)

    for (const shown of [card(page), box(page), page.getByText(SECOND.line)]) {
      await expect(shown).toBeInViewport({ ratio: 1 })
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(PHONE.width)
  })
})

test.describe('Guided practice — when something fails (FR-042, FR-066)', () => {
  test('the opening: Retry starts it again', async ({ page }) => {
    await mockGuidedApis(page)
    const detail = 'Ollama is not running. Start it and try again.'
    await failRoute(page, GUIDED_URLS.open, [{ status: 503, detail }])
    await page.goto(GUIDED_URLS.page)
    await expect(card(page)).toContainText(`The conversation could not be started. ${detail}`)
    await expect(box(page)).toBeDisabled()

    await retry(page).click()

    await expect(card(page)).toContainText(FIRST.goal)
  })

  test('the goal: a plain message, the conversation, and Retry (G13.1, G13.2)', async ({ page }) => {
    await openAfter(page, 0)
    await failRoute(page, GUIDED_URLS.goal, [{ status: 502, detail: 'The answer could not be used.' }])

    await answer(page, 'Quiero dos billetes')

    await expect(card(page)).toHaveText(`${GOAL_FAILED}Retry`)
    await expect(retry(page)).toBeFocused()
    await expect(chat(page)).toContainText('Quiero dos billetes')
    await expect(chat(page)).toContainText(SECOND.line)
    await retry(page).click()
    await expect(card(page)).toContainText(SECOND.goal)
    await expect(box(page)).toBeFocused()
  })

  test('the reply: what was said stays, and Retry brings the answer', async ({ page }) => {
    const server = await openAfter(page, 0)
    const error = 'Ollama stopped. Start it and try again.'
    let isFirst = true
    await page.route(GUIDED_URLS.reply, (route) => {
      if (!isFirst) return route.fallback()
      isFirst = false
      const body = `data: ${JSON.stringify({ token: 'Muy ' })}\n\ndata: ${JSON.stringify({ error })}\n\n`
      return route.fulfill({ headers: { 'Content-Type': 'text/event-stream' }, body })
    })

    await answer(page, 'Quiero dos billetes')

    await expect(card(page)).toContainText(error)
    await expect(chat(page).getByRole('article')).toHaveCount(2)
    await retry(page).click()
    await expect(card(page)).toContainText(SECOND.goal)
    expect(server.attempts).toHaveLength(1)
  })

  test('a reply that came too late is dropped, and the saved chat is followed', async ({ page }) => {
    const server = await openAfter(page, 0)
    await page.route(GUIDED_URLS.reply, (route) => {
      server.addPartnerLine()
      const end = { done: true, message_id: null, is_superseded: true }
      const body = `data: ${JSON.stringify({ token: 'Demasiado tarde' })}\n\ndata: ${JSON.stringify(end)}\n\n`
      return route.fulfill({ headers: { 'Content-Type': 'text/event-stream' }, body })
    })

    await answer(page, 'Quiero dos billetes')

    await expect(card(page)).toContainText(SECOND.goal)
    await expect(chat(page)).toContainText(SECOND.line)
    await expect(page.getByText('Demasiado tarde')).toHaveCount(0)
  })

  test('an attempt that never arrived goes back in the box (FR-063)', async ({ page }) => {
    await openAfter(page, 0)
    await failRoute(page, GUIDED_URLS.attempts, ['lost'])

    await answer(page, 'Quiero dos billetes')

    await expect(page.getByRole('alert')).toContainText('Your message was not sent.')
    await expect(box(page)).toHaveValue('Quiero dos billetes')
    await send(page).click()
    await expect(card(page)).toContainText(SECOND.goal)
  })
})

test.describe('Guided practice — leaving and coming back (FR-067, FR-068, SC-011)', () => {
  test('a reload while the opening is made starts it again', async ({ page }) => {
    await mockGuidedApis(page)
    let isGone = false
    let requests = 0
    await page.route(GUIDED_URLS.open, (route) => {
      requests += 1
      return isGone ? route.fallback() : undefined
    })
    await page.goto(GUIDED_URLS.page)
    await expect(card(page)).toHaveText('Starting the conversation…')

    isGone = true
    await page.reload()

    await expect(card(page)).toContainText(FIRST.goal)
    await expect(chat(page).getByText(FIRST.line)).toHaveCount(1)
    expect(requests).toBe(2)
  })

  test('a reload at a goal keeps it, and what was got across', async ({ page }) => {
    await openAfter(page, 2)

    await page.reload()

    await expect(card(page)).toContainText(GUIDED_SCRIPT[2].goal)
    await expect(got(page)).toHaveCount(2)
    await expect(chat(page).getByRole('article')).toHaveCount(5)
  })

  for (const step of ['reply', 'goal'] as const) {
    test(`a reload while the ${step} is made brings it`, async ({ page }) => {
      await openAfter(page, 0)
      let isGone = false
      await page.route(GUIDED_URLS[step], (route) => (isGone ? route.fallback() : undefined))
      await answer(page, 'Quiero dos billetes')
      await expect(got(page)).toBeVisible()
      if (step === 'goal') await expect(chat(page)).toContainText(SECOND.line)

      isGone = true
      await page.reload()

      await expect(card(page)).toContainText(SECOND.goal)
      await expect(chat(page).getByText('Quiero dos billetes')).toHaveCount(1)
    })
  }

  test('End Chat goes Home', async ({ page }) => {
    const server = await openAfter(page, 1)

    await page.getByRole('button', { name: 'End Chat' }).click()

    await expect(page).toHaveURL('/')
    expect(server.isEnded).toBe(true)
  })

  test('an ended chat has its lines, but no goal and nothing to answer with', async ({ page }) => {
    const server = new GuidedServer().playTo(1)
    server.isEnded = true
    await mockGuidedApis(page, server)
    await page.goto(GUIDED_URLS.page)

    await expect(got(page)).toBeVisible()
    await expect(chat(page)).toContainText(SECOND.line)
    await expect(card(page)).toHaveCount(0)
    await expect(box(page)).toBeDisabled()
  })
})

test.describe('Guided practice — keyboard, announcements and the dark theme (FR-072, FR-073)', () => {
  test('announces the goal, that it got across, and the next goal', async ({ page }) => {
    await listen(page)
    await openAfter(page, 0)
    await expect(saidAloud(page)).toHaveText(`You want to say: ${FIRST.goal}`)

    await answer(page, 'Quiero dos billetes')
    await expect(saidAloud(page)).toHaveText(`You want to say: ${SECOND.goal}`)

    const heard = await heardBy(page)
    expect(heard).toContain('Got it across')
    expect(heard[heard.length - 1]).toBe(`You want to say: ${SECOND.goal}`)
  })

  test('two goals can be answered with the keyboard alone', async ({ page }) => {
    await openAfter(page, 0)
    await box(page).focus()

    for (const { goal } of GUIDED_SCRIPT.slice(1, 3)) {
      await page.keyboard.type('Quiero dos billetes')
      await page.keyboard.press('Enter')
      await expect(card(page)).toContainText(goal)
      await expect(box(page)).toBeFocused()
    }
  })

  test('"Got it across" can be read, on the card and in the chat, in both themes', async ({ page }) => {
    await openAfter(page, 0)
    await holdRoute(page, GUIDED_URLS.reply)
    await answer(page, 'Quiero dos billetes')
    await expect(got(page)).toBeVisible()

    for (const theme of ['light', 'dark']) {
      await page.evaluate((name) => document.documentElement.setAttribute('data-theme', name), theme)
      const text = await got(page).evaluate((element) => getComputedStyle(element).color)
      for (const behind of [card(page), page.locator('main')]) {
        const color = await behind.evaluate((element) => getComputedStyle(element).backgroundColor)
        expect(contrastRatio(text, color)).toBeGreaterThanOrEqual(TEXT_CONTRAST)
      }
    }
  })

  test('the goal and its label can be read in the dark', async ({ page }) => {
    await openAfter(page, 0)
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))

    const colorOf = (text: string) =>
      card(page).getByText(text).evaluate((element) => getComputedStyle(element).color)
    const behind = await card(page).evaluate((element) => getComputedStyle(element).backgroundColor)
    for (const text of ['You want to say', FIRST.goal]) {
      expect(contrastRatio(await colorOf(text), behind)).toBeGreaterThanOrEqual(TEXT_CONTRAST)
    }
  })
})

test.describe('Guided practice — motion (G1.M, G10.M, G11.M, FR-071)', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } })

  /** Every animation that has started, by name, since the page opened. */
  const recordMotion = (page: Page) =>
    page.addInitScript(() => {
      const started: string[] = []
      Object.assign(window, { started })
      document.addEventListener('animationstart', (event) => {
        const lines = document.querySelectorAll('article').length
        started.push(`${event.animationName} after ${lines}`)
      })
    })
  const motions = (page: Page) => page.evaluate(() => (window as unknown as { started: string[] }).started)

  test('the goal rises once the line of the partner is complete', async ({ page }) => {
    await recordMotion(page)
    await mockGuidedApis(page)
    const speak = await holdRoute(page, GUIDED_URLS.open)
    await page.goto(GUIDED_URLS.page)
    await expect(card(page)).toHaveText('Starting the conversation…')
    expect(await motions(page)).not.toContainEqual(expect.stringContaining('motion-rise'))

    speak()

    await expect(card(page)).toContainText(FIRST.goal)
    await expect.poll(() => motions(page)).toContain('motion-rise after 1')
  })

  test('the tick is drawn when a goal is met', async ({ page }) => {
    await recordMotion(page)
    await openAfter(page, 0)
    await holdRoute(page, GUIDED_URLS.reply)
    await answer(page, 'Quiero dos billetes')
    await expect.poll(() => motions(page)).toContainEqual(expect.stringContaining('motion-tick'))
  })
})

test.describe('Guided practice — something else (US7, FR-040, FR-043, FR-044)', () => {
  const [OTHER] = GUIDED_OTHER_GOALS
  const FINDING = 'Finding something else…'
  const FAILED = 'Another goal could not be loaded. This one is still here.'
  const other = (page: Page) => card(page).getByRole('button', { name: 'Something else' })
  const HINTS = { words: [{ word: 'dos billetes', meaning: 'two tickets' }], start: null, phrase: null }

  /** At the first goal, with one hint open. */
  async function openHinted(page: Page) {
    const server = new GuidedServer().playTo(0)
    Object.assign(server.goals[0], { hints_opened: 1, hints: HINTS })
    await mockGuidedApis(page, server)
    await page.goto(GUIDED_URLS.page)
    await expect(card(page)).toContainText('dos billetes')
    return server
  }

  test('another goal for the same line, with closed hints (G12.1, G12.2, G12.3)', async ({ page }) => {
    await openHinted(page)

    await other(page).click()

    await expect(card(page)).toContainText(OTHER)
    await expect(card(page)).not.toContainText(FIRST.goal)
    await expect(card(page).getByRole('group', { name: 'Hints' })).toHaveCount(0)
    await expect(card(page).getByRole('button', { name: 'Hint', exact: true })).toBeVisible()
    await expect(page.getByRole('article')).toHaveCount(1)
    await expect(page.getByText(FIRST.line)).toBeVisible()
  })

  test('says that it looks for one, with the keyboard alone, and focus goes on', async ({ page }) => {
    await openHinted(page)
    const release = await holdRoute(page, GUIDED_URLS.swap)

    await other(page).focus()
    await page.keyboard.press('Enter')
    await expect(card(page)).toContainText(FINDING)
    await expect(saidAloud(page)).toHaveText(FINDING)
    await expect(other(page)).toBeFocused()
    await expect(other(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(box(page)).toBeEnabled()
    release()

    await expect(saidAloud(page)).toHaveText(`You want to say: ${OTHER}`)
    await expect(box(page)).toBeFocused()
  })

  test('without another goal, this one and its hints stay, and it can be tried again', async ({ page }) => {
    await openHinted(page)
    await failRoute(page, GUIDED_URLS.swap, [{ status: 502, detail: 'The answer could not be used.' }])

    await other(page).click()

    await expect(card(page)).toContainText(FAILED)
    await expect(saidAloud(page)).toHaveText(FAILED)
    await expect(card(page)).toContainText(FIRST.goal)
    await expect(card(page)).toContainText('dos billetes')
    await expect(other(page)).toBeFocused()

    await other(page).click()
    await expect(card(page)).toContainText(OTHER)
  })

  test('an attempt sent meanwhile counts for the goal that showed', async ({ page }) => {
    const server = await openHinted(page)
    server.verdicts.push(VERDICTS.missed)
    const release = await holdRoute(page, GUIDED_URLS.swap)
    await other(page).click()

    await box(page).fill('Quiero dos billetes')
    await page.keyboard.press('Enter')
    await expect(card(page)).toContainText(VERDICTS.missed.feedback)
    const late = page.waitForResponse(GUIDED_URLS.swap)
    release()
    await late

    await expect(card(page)).toContainText(FIRST.goal)
    await expect(card(page)).not.toContainText(FAILED)
    await expect(other(page)).toHaveCount(0)
  })

  test('an attempt for a goal that is gone comes back, beside the new goal', async ({ page }) => {
    const server = await openHinted(page)
    // The server has swapped the goal, but its answer is still on its way.
    await page.route(GUIDED_URLS.swap, () => {})
    await other(page).click()
    server.swap(server.goals[0].id)

    await box(page).fill('Quiero dos billetes')
    await page.keyboard.press('Enter')

    await expect(card(page)).toContainText(OTHER)
    await expect(page.getByText(GUIDED_CHANGED)).toBeVisible()
    await expect(box(page)).toHaveValue('Quiero dos billetes')
    await expect(box(page)).toBeFocused()
    await send(page).click()
    await expect(chat(page)).toContainText('Quiero dos billetes')
    await expect(got(page)).toBeVisible()
  })

  test('is off while an attempt is checked (G7)', async ({ page }) => {
    await openHinted(page)
    await holdRoute(page, GUIDED_URLS.attempts)

    await box(page).fill('Quiero dos billetes')
    await page.keyboard.press('Enter')

    await expect(page.getByText('Checking your meaning…').first()).toBeVisible()
    await expect(other(page)).toHaveAttribute('aria-disabled', 'true')
  })

  test('a reload meanwhile shows the goal that is saved', async ({ page }) => {
    const server = await openHinted(page)
    await page.route(GUIDED_URLS.swap, () => {})
    await other(page).click()
    await expect(card(page)).toContainText(FINDING)

    await page.reload()
    await expect(card(page)).toContainText(FIRST.goal)
    await expect(card(page)).not.toContainText(FINDING)

    server.swap(server.goals[0].id)
    await page.reload()
    await expect(card(page)).toContainText(OTHER)
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`can be read, and is large enough to touch, in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
      await page.setViewportSize(PHONE)
      await openHinted(page)

      const [colour, background] = await other(page).evaluate((element) => [
        getComputedStyle(element).color,
        getComputedStyle(element.closest('section')!).backgroundColor,
      ])

      expect(contrastRatio(colour, background)).toBeGreaterThanOrEqual(TEXT_CONTRAST)
      expect((await other(page).boundingBox())!.height).toBeGreaterThanOrEqual(44)
      await expect(other(page)).toBeInViewport({ ratio: 1 })
    })
  }
})
