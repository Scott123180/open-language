import { test, expect, type Locator, type Page } from '@playwright/test'
import {
  contrastRatio,
  failRoute,
  GUIDED_CHANGED,
  GUIDED_REDONE,
  GUIDED_SCRIPT,
  GUIDED_URLS,
  GuidedServer,
  holdRoute,
  leavePage,
  mockGuidedApis,
  READY_RING,
  recordSpeech,
  mockTranscription,
  stubMicrophone,
  summaryFixture,
  VERDICTS,
} from './fixtures'

test.afterEach(({ page }) => leavePage(page))

const PHONE = { width: 360, height: 640 }
const TOUCH_TARGET = 44
const TEXT_CONTRAST = 4.5
const REDOING = 'Redoing your last message'
const [FIRST, SECOND] = GUIDED_SCRIPT
/** What the server says for the first learner line of a chat that is under way. */
const OLD = 'Respuesta 1'
const NEW = 'Quiero dos billetes a Sevilla para mañana por la mañana.'
const HINTS = {
  words: [{ word: 'dos billetes', meaning: 'two tickets' }],
  start: 'Quiero dos billetes…',
  phrase: null,
}

type Found = keyof typeof VERDICTS

const card = (page: Page) => page.getByRole('region', { name: 'Goal' })
const chat = (page: Page) => page.getByRole('region', { name: 'Chat messages' })
const box = (page: Page) => page.getByRole('textbox', { name: 'Type a message' })
const send = (page: Page) => page.getByRole('button', { name: 'Send message' })
const redo = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true })
const cancel = (page: Page) => page.getByRole('button', { name: 'Cancel' })
const strip = (page: Page) => page.locator('footer').getByText(REDOING)
const attempt = (page: Page) => page.getByRole('article', { name: 'Your attempt, not sent yet' })
const line = (page: Page, text: string) => page.getByRole('article').filter({ hasText: text })
const button = (page: Page, name: string) => card(page).getByRole('button', { name, exact: true })
const saidAloud = (page: Page) => page.locator('main > [aria-live="polite"]')

/** A line's opacity, with its surroundings: 1, or 0.45 while it is dimmed. */
const opacityOf = (shown: Locator) =>
  shown.evaluate((element) => {
    let opacity = 1
    for (let at: Element | null = element; at; at = at.parentElement)
      opacity *= Number(getComputedStyle(at).opacity)
    return opacity
  })

/** One goal was answered, with two hints open, and the next one is showing with one. */
async function openChat(page: Page, ...verdicts: Found[]) {
  const server = new GuidedServer().playTo(1)
  Object.assign(server.goals[0], { hints_opened: 2, hints: HINTS })
  Object.assign(server.goals[1], {
    hints_opened: 1,
    hints: { words: [{ word: 'la ventana', meaning: 'the window' }], start: null, phrase: null },
  })
  server.verdicts.push(...verdicts.map((found) => VERDICTS[found]))
  await mockGuidedApis(page, server)
  await page.goto(GUIDED_URLS.page)
  await expect(card(page)).toContainText(SECOND.goal)
  return server
}

async function openRedo(page: Page, ...verdicts: Found[]) {
  const server = await openChat(page, ...verdicts)
  await redo(page).click()
  await expect(card(page)).toContainText(FIRST.goal)
  return server
}

async function answer(page: Page, words: string) {
  await box(page).fill(words)
  await send(page).click()
}

async function expectOldExchange(page: Page) {
  await expect(strip(page)).toHaveCount(0)
  for (const text of [OLD, SECOND.line]) {
    await expect.poll(() => opacityOf(line(page, text))).toBe(1)
  }
  await expect(card(page)).toContainText(SECOND.goal)
  await expect(card(page)).toContainText('la ventana')
  await expect(button(page, 'Something else')).toBeVisible()
}

async function expectReplaced(page: Page) {
  await expect(line(page, OLD)).toHaveCount(0)
  await expect(line(page, SECOND.line)).toHaveCount(0)
  await expect(line(page, FIRST.line)).toBeVisible()
  await expect(line(page, GUIDED_REDONE.line)).toBeVisible()
  await expect(card(page)).toContainText(GUIDED_REDONE.goal)
  await expect(strip(page)).toHaveCount(0)
}

test.describe('Guided redo — the four scenarios (012 US6)', () => {
  test('brings back the goal, its hints and the words (G11.4, R4.1)', async ({ page }) => {
    await openChat(page)
    await expect(redo(page)).toHaveCount(1)

    await redo(page).click()

    await expect(card(page)).toContainText(FIRST.goal)
    await expect(card(page)).toContainText('Quiero dos billetes…')
    await expect(card(page)).not.toContainText('la ventana')
    await expect(button(page, 'Something else')).toHaveCount(0)
    await expect(box(page)).toHaveValue(OLD)
    await expect(box(page)).toBeFocused()
    await expect(box(page)).toHaveCSS('box-shadow', READY_RING)
    await expect(strip(page)).toBeVisible()
    await expect(redo(page)).toHaveCount(0)
    for (const text of [OLD, SECOND.line]) {
      await expect.poll(() => opacityOf(line(page, text))).toBeCloseTo(0.45)
    }
    expect(await opacityOf(line(page, FIRST.line))).toBe(1)
  })

  test('Cancel brings back the exchange, the newer goal and the unsent text (R4.2)', async ({ page }) => {
    const server = await openChat(page)
    await box(page).fill('Sí,')
    await redo(page).click()
    await box(page).fill('something else')

    await cancel(page).click()

    await expectOldExchange(page)
    await expect(box(page)).toHaveValue('Sí,')
    await expect(redo(page)).toBeFocused()
    expect(server.attempts).toEqual([])
  })

  test('an accepted version replaces the exchange, also after a reload (R5.1)', async ({ page }) => {
    const server = await openRedo(page)

    await answer(page, NEW)

    await expectReplaced(page)
    await expect(line(page, NEW)).toContainText('Got it across')
    expect(server.attempts).toMatchObject([{ replaces_message_id: 2 }])
    await page.reload()
    await expectReplaced(page)
    await expect(redo(page)).toHaveCount(1)
  })

  test('after a miss the exchange is still there, and Continue replaces it', async ({ page }) => {
    await openRedo(page, 'missed')

    await answer(page, 'Quiero dos billetes')
    await expect(card(page)).toContainText(VERDICTS.missed.feedback)
    await expect(card(page)).toContainText(FIRST.goal)
    await expect(strip(page)).toBeVisible()
    await expect.poll(() => opacityOf(line(page, OLD))).toBeCloseTo(0.45)
    expect(await opacityOf(attempt(page))).toBe(1)

    await button(page, 'Continue').click()
    await expectReplaced(page)
  })

  test('after a miss, Try again keeps the redo', async ({ page }) => {
    const server = await openRedo(page, 'missed')
    await answer(page, 'Quiero dos billetes')

    await button(page, 'Try again').click()
    await expect(strip(page)).toBeVisible()
    await expect(box(page)).toHaveValue('Quiero dos billetes')
    await expect(card(page)).toContainText(FIRST.goal)

    await expect(send(page)).toBeEnabled()
    await answer(page, NEW)
    await expectReplaced(page)
    expect(server.attempts).toHaveLength(2)
  })
})

test.describe('Guided redo — Cancel at any moment (FR-017, FR-065, SC-005)', () => {
  test('after a miss', async ({ page }) => {
    await openRedo(page, 'missed')
    await answer(page, 'Quiero dos billetes')
    await expect(card(page)).toContainText(VERDICTS.missed.feedback)

    await cancel(page).click()

    await expectOldExchange(page)
    await expect(attempt(page)).toHaveCount(0)
    await expect(box(page)).toHaveValue('')
  })

  test('while it is checked, also when the result comes late', async ({ page }) => {
    await openRedo(page, 'missed')
    const release = await holdRoute(page, GUIDED_URLS.attempts)
    await answer(page, 'Quiero dos billetes')
    await expect(chat(page)).toContainText('Checking your meaning…')

    await cancel(page).click()
    await expectOldExchange(page)
    await box(page).fill('Sí,')
    const late = page.waitForResponse(GUIDED_URLS.attempts)
    release()
    await late

    await expect(box(page)).toHaveValue('Sí,')
    await expect(card(page)).toContainText(SECOND.goal)
    await expect(card(page)).not.toContainText(VERDICTS.missed.feedback)
  })

  test('after a miss and a second version that never arrived: neither is left', async ({ page }) => {
    const server = await openRedo(page, 'missed')
    await box(page).fill('Quiero dos')
    await send(page).click()
    await expect(card(page)).toContainText(VERDICTS.missed.feedback)
    await failRoute(page, GUIDED_URLS.attempts, ['lost'])
    await box(page).fill(NEW)
    await send(page).click()
    await expect(page.getByText('Your message was not sent.')).toBeVisible()

    await cancel(page).click()

    await expect(card(page)).toContainText(SECOND.goal)
    await expect.poll(() => server.attempt).toBeNull()
    await expect(attempt(page)).toHaveCount(0)
    await expect(button(page, 'Continue')).toHaveCount(0)
    await expect(line(page, OLD)).toBeVisible()
  })

  for (const arrival of ['before', 'after'] as const) {
    test(`a version reported as not sent that arrives ${arrival} Cancel is not left`, async ({ page }) => {
      const server = await openRedo(page, 'missed')
      await failRoute(page, GUIDED_URLS.attempts, ['lost'])
      const sent = page.waitForRequest(GUIDED_URLS.attempts)
      await answer(page, NEW)
      const late = (await sent).postDataJSON()
      await expect(page.getByText('Your message was not sent.')).toBeVisible()
      if (arrival === 'before') server.send(late)
      const dropped = page.waitForResponse(GUIDED_URLS.attempt)

      await cancel(page).click()
      await dropped
      if (arrival === 'after') server.send(late)

      expect(server.attempt).toBeNull()
      await expectOldExchange(page)
      await page.reload()
      await expect(line(page, OLD)).toBeVisible()
    })
  }

  test('a Cancel that is lost is sent again, so that a late version is refused', async ({ page }) => {
    const server = await openRedo(page)
    await failRoute(page, GUIDED_URLS.attempts, ['lost'])
    await failRoute(page, GUIDED_URLS.attempt, ['lost'])
    const sent = page.waitForRequest(GUIDED_URLS.attempts)
    await answer(page, NEW)
    const late = (await sent).postDataJSON()
    await expect(page.getByText('Your message was not sent.')).toBeVisible()
    const dropped = page.waitForResponse(GUIDED_URLS.attempt)

    await cancel(page).click()
    await dropped

    expect(server.send(late)).toBeNull()
    await expectOldExchange(page)
  })

  test('too late: the new version stays', async ({ page }) => {
    const server = await openRedo(page)
    await page.route(GUIDED_URLS.attempts, (route) => {
      server.receive(route.request().postDataJSON())
      // Never answered: the learner is faster.
    })
    await answer(page, NEW)
    await expect(attempt(page)).toBeVisible()
    server.check()

    await cancel(page).click()

    await expectReplaced(page)
    await expect(box(page)).toHaveValue('')
  })

  test('a version sent after a swap that is not known here comes back to the open redo', async ({ page }) => {
    const server = await openChat(page)
    await page.route(GUIDED_URLS.swap, () => {})
    await button(page, 'Something else').click()
    server.swap(server.goals[1].id)
    await redo(page).click()
    await box(page).fill(NEW)
    await send(page).click()

    await expect(page.getByText(GUIDED_CHANGED)).toBeVisible()
    await expect(strip(page)).toBeVisible()
    await expect(box(page)).toHaveValue(NEW)
    await expect(card(page)).toContainText(FIRST.goal)
    await send(page).click()
    await expect(line(page, NEW)).toBeVisible()
    await expect(line(page, OLD)).toHaveCount(0)
  })

  test('a version that cannot be sent keeps all, and says so (FR-025)', async ({ page }) => {
    await openRedo(page)
    await failRoute(page, GUIDED_URLS.attempts, ['lost'])

    await answer(page, NEW)

    await expect(page.getByText('Your message was not sent.')).toBeVisible()
    await expect(box(page)).toHaveValue(NEW)
    await expect(strip(page)).toBeVisible()
    await cancel(page).click()
    await expectOldExchange(page)
    await expect(page.getByText('Your message was not sent.')).toHaveCount(0)
  })

  test('while the next goal is made: it goes on, and is there after Cancel', async ({ page }) => {
    const server = new GuidedServer().playTo(1)
    server.goals.pop()
    await mockGuidedApis(page, server)
    const release = await holdRoute(page, GUIDED_URLS.goal)
    await page.goto(GUIDED_URLS.page)
    await expect(card(page)).toContainText('Preparing your next goal…')

    await redo(page).click()
    await expect(card(page)).toContainText(FIRST.goal)
    const made = page.waitForResponse(GUIDED_URLS.goal)
    release()
    await made
    await expect(card(page)).toContainText(FIRST.goal)

    await cancel(page).click()
    await expect(card(page)).toContainText(SECOND.goal)
  })
})

test.describe('Guided redo — a reload drops it (FR-067)', () => {
  test('before anything was sent', async ({ page }) => {
    await openRedo(page)

    await page.reload()

    await expectOldExchange(page)
    await expect(box(page)).toHaveValue('')
  })

  test('while the new version is checked', async ({ page }) => {
    const server = await openRedo(page)
    await page.route(GUIDED_URLS.attempts, (route) => {
      server.receive(route.request().postDataJSON())
    })
    await answer(page, NEW)
    await expect(attempt(page)).toBeVisible()

    await page.reload()

    await expectOldExchange(page)
    await expect(attempt(page)).toHaveCount(0)
  })

  for (const found of ['missed', 'failed'] as const) {
    test(`after "${found}"`, async ({ page }) => {
      await openRedo(page, found)
      await answer(page, 'Quiero dos billetes')
      await expect(card(page)).toContainText(VERDICTS[found].feedback)

      await page.reload()

      await expectOldExchange(page)
      await expect(attempt(page)).toHaveCount(0)
    })
  }

  test('but not a version that has joined', async ({ page }) => {
    await openRedo(page)
    const release = await holdRoute(page, GUIDED_URLS.reply)
    await answer(page, NEW)
    await expect(line(page, NEW)).toContainText('Got it across')

    await page.reload()
    await expect(line(page, NEW)).toBeVisible()
    release()

    await expectReplaced(page)
  })
})

test.describe('Guided redo — what hangs on the exchange (FR-018, FR-022, FR-028)', () => {
  test('a new recording replaces all of the text', async ({ page }) => {
    await stubMicrophone(page)
    await openRedo(page)
    await mockTranscription(page, NEW)

    await recordSpeech(page)

    await expect(box(page)).toHaveValue(NEW)
    await expect(strip(page)).toBeVisible()
  })

  test('an open Summary is replaced', async ({ page }) => {
    await openChat(page)
    let point = 'Old point.'
    await page.route('/api/conversations/4/summary', (route) =>
      route.fulfill({
        json: summaryFixture(4, [{ conversation_language: point, english: point }]),
      }),
    )
    await page.getByRole('button', { name: 'Summary' }).click()
    const panel = page.getByRole('region', { name: 'Conversation summary' })
    await expect(panel).toContainText('Old point.')
    point = 'New point.'
    const release = await holdRoute(page, GUIDED_URLS.reply)

    await redo(page).click()
    await answer(page, NEW)
    await expect(panel).not.toContainText('Old point.')
    release()

    await expect(panel).toContainText('New point.')
  })
})

test.describe('Guided redo — motion, keyboard, themes and phones (FR-034, FR-071 to FR-073)', () => {
  test('the exchange dims in 150 ms and folds in 250 ms', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.addInitScript(() => {
      document.addEventListener('animationstart', ({ target, animationName }) => {
        if (!/^motion-(dim|fold)$/.test(animationName)) return
        const root = document.documentElement
        const { animationDuration } = getComputedStyle(target as Element)
        root.dataset.motion = `${root.dataset.motion ?? ''}${animationName} ${animationDuration};`
      })
    })
    await openRedo(page)

    await answer(page, NEW)
    await expectReplaced(page)

    const seen = await page.locator('html').getAttribute('data-motion')
    expect([...new Set(seen!.split(';').filter(Boolean))]).toEqual([
      'motion-dim 0.15s',
      'motion-fold 0.25s',
    ])
  })

  test('with reduced motion it is dimmed, and then gone, at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openRedo(page)
    expect(await opacityOf(line(page, OLD))).toBeCloseTo(0.45)

    await answer(page, NEW)

    await expectReplaced(page)
  })

  test('works with the keyboard alone, and is announced', async ({ page }) => {
    await openChat(page)
    await redo(page).focus()
    await page.keyboard.press('Enter')
    await expect(box(page)).toBeFocused()
    await expect(saidAloud(page)).toHaveText(`${REDOING}. You want to say: ${FIRST.goal}`)

    await cancel(page).focus()
    await page.keyboard.press('Enter')
    await expect(redo(page)).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(box(page)).toBeFocused()
    await page.keyboard.press('Control+A')
    await page.keyboard.type(NEW)
    await page.keyboard.press('Enter')
    await expectReplaced(page)
    await expect(box(page)).toBeFocused()
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`Redo and the strip can be read in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
      await openChat(page)
      const contrastOf = async (part: Locator) => {
        const [text, back] = await part.evaluate((element) => {
          const isClear = (colour: string) => colour === 'rgba(0, 0, 0, 0)'
          let behind: Element = element
          while (behind.parentElement && isClear(getComputedStyle(behind).backgroundColor))
            behind = behind.parentElement
          return [getComputedStyle(element).color, getComputedStyle(behind).backgroundColor]
        })
        return contrastRatio(text, back)
      }
      expect(await contrastOf(redo(page))).toBeGreaterThanOrEqual(TEXT_CONTRAST)

      await redo(page).click()

      for (const part of [strip(page), cancel(page)]) {
        expect(await contrastOf(part)).toBeGreaterThanOrEqual(TEXT_CONTRAST)
      }
    })
  }

  test('on a small phone, after a miss with hints, all that matters is in sight', async ({ page }) => {
    await page.setViewportSize(PHONE)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openRedo(page, 'misheard')

    await answer(page, 'Quiero dos billetes')
    await expect(card(page)).toContainText(VERDICTS.misheard.feedback)

    const parts = [
      card(page).getByText('Say that you want'),
      ...[button(page, 'Try again'), button(page, 'Continue')],
      ...[strip(page), cancel(page), box(page), send(page)],
    ]
    for (const part of parts) await expect(part).toBeInViewport({ ratio: 1 })
    const { width, height } = (await cancel(page).boundingBox())!
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(TOUCH_TARGET)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(PHONE.width)
  })
})

test.describe('Redo in guided practice — what is redone is in view (R4.1)', () => {
  // The button that has focus after Cancel comes first, and then the partner's line (FR-073).
  for (const { size, viewport, fitsBoth } of [
    { size: 'a small phone', viewport: PHONE, fitsBoth: false },
    { size: 'a wide screen', viewport: { width: 1100, height: 720 }, fitsBoth: true },
  ]) {
    test(`on ${size}, with hints open, through the whole redo`, async ({ page }) => {
      await page.setViewportSize(viewport)
      // Scrolls at once, so that nothing moves after the look.
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const server = await openChat(page, 'missed')
      server.goals[0].hints = { ...HINTS, words: Array(3).fill(HINTS.words[0]) } as typeof HINTS
      await page.reload()
      await expect(card(page)).toContainText(SECOND.goal)
      const words = line(page, OLD).getByText(OLD)

      await redo(page).click()
      await expect(card(page)).toContainText(HINTS.start)
      await expect(words).toBeInViewport({ ratio: 1 })

      await box(page).fill('Quiero dos billetes')
      await page.keyboard.press('Enter')
      await expect(card(page)).toContainText(VERDICTS.missed.feedback)
      await expect(attempt(page)).toBeInViewport({ ratio: 1 })

      await button(page, 'Try again').click()
      await expect(attempt(page)).toHaveCount(0)
      await expect(words).toBeInViewport({ ratio: 1 })

      await cancel(page).click()
      await expect(card(page)).toContainText(SECOND.goal)
      await expect(redo(page)).toBeFocused()
      await expect(redo(page)).toBeInViewport({ ratio: 1 })
      if (fitsBoth)
        await expect(line(page, SECOND.line).getByText(SECOND.line)).toBeInViewport({ ratio: 1 })
    })
  }
})
