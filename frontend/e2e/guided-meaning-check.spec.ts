import { test, expect, type Page } from '@playwright/test'
import {
  contrastRatio,
  failRoute,
  GUIDED_SCRIPT,
  GUIDED_URLS,
  GuidedServer,
  holdRoute,
  leavePage,
  mockGuidedApis,
  mockTranscription,
  READY_RING,
  recordSpeech,
  stubMicrophone,
  VERDICTS,
} from './fixtures'

test.afterEach(({ page }) => leavePage(page))

const PHONE = { width: 360, height: 640 }
const TEXT_CONTRAST = 4.5
const CHECKING = 'Checking your meaning…'
const PART = 'Quiero dos billetes a Sevilla.'
const FULL = 'Quiero dos billetes a Sevilla para mañana por la mañana.'
const [FIRST, SECOND] = GUIDED_SCRIPT

type Found = keyof typeof VERDICTS

const card = (page: Page) => page.getByRole('region', { name: 'Goal' })
const box = (page: Page) => page.getByRole('textbox', { name: 'Type a message' })
const send = (page: Page) => page.getByRole('button', { name: 'Send message' })
const chat = (page: Page) => page.getByRole('region', { name: 'Chat messages' })
const attempt = (page: Page) => page.getByRole('article', { name: 'Your attempt, not sent yet' })
const message = (page: Page) => page.getByRole('article', { name: 'Your message' })
const got = (page: Page) => chat(page).getByText('Got it across')
const button = (page: Page, name: string) => card(page).getByRole('button', { name, exact: true })
const mark = (page: Page) => card(page).locator('mark')
const saidAloud = (page: Page) => page.locator('main > [aria-live="polite"]')

/** Opens a chat at its first goal. The next checks will find `verdicts`, and then accept. */
async function openChat(page: Page, ...verdicts: Found[]) {
  const server = new GuidedServer().playTo(0)
  server.verdicts.push(...verdicts.map((found) => VERDICTS[found]))
  await mockGuidedApis(page, server)
  await page.goto(GUIDED_URLS.page)
  await expect(card(page)).toContainText(FIRST.goal)
  return server
}

async function answer(page: Page, words: string) {
  await box(page).fill(words)
  await send(page).click()
}

/** Opens a chat whose first attempt has been judged. */
async function openJudged(page: Page, ...verdicts: [Found, ...Found[]]) {
  const server = await openChat(page, ...verdicts)
  await answer(page, PART)
  await expect(card(page)).toContainText(VERDICTS[verdicts[0]].feedback)
  return server
}

test.describe('Meaning check — while it is checked (012 US5, FR-040, FR-052, FR-053)', () => {
  test('the attempt is dashed, says so, and nothing can be sent (G7.1, G7.2)', async ({ page }) => {
    await openChat(page, 'missed')
    const release = await holdRoute(page, GUIDED_URLS.attempts)

    await answer(page, PART)

    await expect(attempt(page)).toContainText(CHECKING)
    await expect(saidAloud(page)).toHaveText(CHECKING)
    await expect(attempt(page).getByText(PART)).toHaveCSS('border-style', 'dashed')
    await expect(message(page)).toHaveCount(0)
    await expect(box(page)).toBeDisabled()
    await expect(box(page)).toHaveValue('')
    await expect(page.getByRole('button', { name: 'Processing…' })).toBeDisabled()
    await expect(card(page)).toContainText(FIRST.goal)
    release()
    await expect(card(page)).toContainText(VERDICTS.missed.feedback)
    await expect(attempt(page)).not.toContainText(CHECKING)
  })

  test('a hint can still be opened, and is there after the feedback', async ({ page }) => {
    const server = await openChat(page, 'missed')
    const release = await holdRoute(page, GUIDED_URLS.attempts)
    await page.route(/\/goals\/\d+\/hints$/, (route) => {
      const words = [{ word: 'dos billetes', meaning: 'two tickets' }]
      Object.assign(server.goals[0], { hints_opened: 1, hints: { words, start: null, phrase: null } })
      return route.fulfill({ json: server.state() })
    })
    await answer(page, PART)
    await expect(attempt(page)).toContainText(CHECKING)

    await button(page, 'Hint').click()

    await expect(card(page)).toContainText('two tickets')
    await expect(attempt(page)).toContainText(CHECKING)
    release()
    await expect(card(page)).toContainText(VERDICTS.missed.feedback)
    await expect(card(page)).toContainText('two tickets')
    await expect(button(page, 'Next hint: how it starts')).toHaveCount(0)
  })

  test('an accepted one becomes a message, and the chat goes on (G10.1, G10.3)', async ({ page }) => {
    await openChat(page)
    const speak = await holdRoute(page, GUIDED_URLS.reply)

    await answer(page, 'Dos para Sevilla, mañana temprano.')

    await expect(message(page)).toContainText('Got it across')
    await expect(attempt(page)).toHaveCount(0)
    speak()
    await expect(card(page)).toContainText(SECOND.goal)
  })
})

test.describe('Meaning check — a miss (FR-057, FR-060, FR-061)', () => {
  test('names the missing part, and marks it in the goal (G8.1, G8.2)', async ({ page }) => {
    await openJudged(page, 'missed')

    await expect(mark(page)).toHaveText('tomorrow morning')
    await expect(card(page).getByRole('button')).toHaveText(['Continue', 'Try again'])
    await expect(attempt(page)).toContainText(PART)
    await expect(saidAloud(page)).toHaveText(VERDICTS.missed.feedback)
    await expect(got(page)).toHaveCount(0)
  })

  test('marks the whole goal when nothing came across', async ({ page }) => {
    await openJudged(page, 'nothing')

    await expect(mark(page)).toHaveText(FIRST.goal)
    await expect(button(page, 'Continue')).toBeVisible()
  })

  test('marks nothing for words in the native language', async ({ page }) => {
    await openJudged(page, 'native')

    await expect(mark(page)).toHaveCount(0)
    await expect(card(page).getByRole('button')).toHaveText(['Continue', 'Try again'])
    await button(page, 'Try again').click()
    await expect(button(page, 'Hint')).toBeVisible()
  })

  test('says that speech may have been misheard', async ({ page }) => {
    await stubMicrophone(page)
    await mockTranscription(page, PART)
    const server = await openChat(page, 'misheard')

    await recordSpeech(page)
    await expect(box(page)).toHaveValue(PART)
    await send(page).click()

    await expect(card(page)).toContainText('It may also have been misheard.')
    expect(server.attempts).toMatchObject([{ input_source: 'voice' }])
  })
})

test.describe('Meaning check — Try again (FR-059)', () => {
  test('puts the words back with focus, to add to them (G9.1, G9.2, G9.3)', async ({ page }) => {
    const server = await openChat(page, 'missed')
    const words = [{ word: 'dos billetes', meaning: 'two tickets' }]
    Object.assign(server.goals[0], { hints_opened: 1, hints: { words, start: null, phrase: null } })
    await answer(page, PART)

    await button(page, 'Try again').click()

    await expect(box(page)).toHaveValue(PART)
    await expect(box(page)).toBeFocused()
    await expect(box(page)).toHaveCSS('box-shadow', READY_RING)
    await expect(attempt(page)).toHaveCount(0)
    await expect(mark(page)).toHaveCount(0)
    await expect(card(page)).not.toContainText('Nearly.')
    await expect(card(page)).toContainText('two tickets')
    await answer(page, FULL)
    await expect(message(page)).toContainText(FULL)
    await expect(card(page)).toContainText(SECOND.goal)
    // Opening the chat raises the round, as every resume does.
    expect(server.attempts).toMatchObject([{ round: 2 }, { round: 3, content: FULL }])
  })

  test('keeps Send off until the attempt is gone', async ({ page }) => {
    await openJudged(page, 'missed')
    const release = await holdRoute(page, GUIDED_URLS.attempt)

    await button(page, 'Try again').click()

    await expect(box(page)).toHaveValue(PART)
    await expect(box(page)).toBeEnabled()
    await expect(send(page)).toBeDisabled()
    release()
    await expect(send(page)).toBeEnabled()
    await expect(box(page)).toBeFocused()
  })

  test('takes the place of heard words that wait, behind the typed ones', async ({ page }) => {
    await stubMicrophone(page)
    await mockTranscription(page, 'una cosa')
    await openJudged(page, 'missed')
    await box(page).fill('Hola,')
    await recordSpeech(page)
    await expect(box(page)).toHaveValue('Hola, una cosa')

    await button(page, 'Try again').click()

    await expect(box(page)).toHaveValue(`Hola, ${PART}`)
  })

  test('is not needed: a new attempt replaces the missed one', async ({ page }) => {
    const server = await openJudged(page, 'missed')

    await answer(page, FULL)

    await expect(message(page)).toHaveCount(1)
    await expect(message(page)).toContainText(FULL)
    await expect(chat(page).getByText(PART, { exact: true })).toHaveCount(0)
    expect(server.attempts).toHaveLength(2)
  })
})

test.describe('Meaning check — Continue and a failed check (FR-058, FR-062)', () => {
  for (const found of ['missed', 'nothing', 'native', 'failed'] as const) {
    test(`Continue after "${found}": a plain message, and a reply (G8.3)`, async ({ page }) => {
      await openJudged(page, found)

      await button(page, 'Continue').click()

      await expect(message(page)).toContainText(PART)
      await expect(attempt(page)).toHaveCount(0)
      await expect(card(page)).toContainText(SECOND.goal)
      await expect(got(page)).toHaveCount(0)
    })
  }

  test('a failed check keeps the words and is not called wrong; Retry checks again (G7.3)', async ({ page }) => {
    const server = await openJudged(page, 'failed')
    await expect(attempt(page)).toContainText(PART)
    await expect(mark(page)).toHaveCount(0)
    await expect(card(page).getByRole('button')).toHaveText(['Continue', 'Retry'])
    await expect(button(page, 'Retry')).toBeFocused()
    const release = await holdRoute(page, GUIDED_URLS.check)

    await button(page, 'Retry').click()
    await expect(attempt(page)).toContainText(CHECKING)
    release()

    await expect(message(page)).toContainText('Got it across')
    expect(server.attempts).toHaveLength(1)
  })

  test('a new attempt replaces one whose check failed', async ({ page }) => {
    await openJudged(page, 'failed')

    await answer(page, FULL)

    await expect(message(page)).toContainText(FULL)
    await expect(chat(page).getByText(PART, { exact: true })).toHaveCount(0)
  })

  test('a lost Continue says so, and can be pressed again', async ({ page }) => {
    await openJudged(page, 'missed')
    await failRoute(page, GUIDED_URLS.continue, ['lost'])

    await button(page, 'Continue').click()
    await expect(page.getByRole('alert')).toContainText('The connection was lost.')
    await button(page, 'Continue').click()

    await expect(card(page)).toContainText(SECOND.goal)
  })
})

test.describe('Meaning check — leaving and coming back (FR-066, FR-067, SC-011)', () => {
  test('a reload while it is checked keeps the attempt, and finds the result', async ({ page }) => {
    const server = await openChat(page, 'missed')
    server.receive({ attempt_id: 'a1', content: PART })
    await page.reload()
    await expect(attempt(page)).toContainText(CHECKING)
    await expect(box(page)).toBeDisabled()

    server.check()

    await expect(card(page)).toContainText(VERDICTS.missed.feedback)
    await expect(button(page, 'Try again')).toBeFocused()
  })

  test('a reload while it is checked goes on when it was accepted', async ({ page }) => {
    const server = await openChat(page)
    server.receive({ attempt_id: 'a1', content: PART })
    await page.reload()
    await expect(attempt(page)).toContainText(CHECKING)

    server.check()

    await expect(message(page)).toContainText(PART)
    await expect(got(page)).toBeVisible()
    await expect(card(page)).toContainText(SECOND.goal)
  })

  for (const found of ['missed', 'native', 'failed'] as const) {
    test(`a reload after "${found}" shows it as it was`, async ({ page }) => {
      await openJudged(page, found)

      await page.reload()

      await expect(card(page)).toContainText(VERDICTS[found].feedback)
      await expect(attempt(page)).toContainText(PART)
      await expect(mark(page)).toHaveCount(VERDICTS[found].marks.length)
      await button(page, 'Continue').click()
      await expect(card(page)).toContainText(SECOND.goal)
    })
  }

  test('a reload after Try again brings the goal, and an empty box', async ({ page }) => {
    await openJudged(page, 'missed')
    await button(page, 'Try again').click()
    await expect(send(page)).toBeEnabled()

    await page.reload()

    await expect(card(page)).toContainText(FIRST.goal)
    await expect(attempt(page)).toHaveCount(0)
    await expect(box(page)).toHaveValue('')
  })

  test('End Chat works with an attempt that was not decided', async ({ page }) => {
    const server = await openJudged(page, 'missed')

    await page.getByRole('button', { name: 'End Chat' }).click()

    await expect(page).toHaveURL('/')
    expect(server.isEnded).toBe(true)
  })
})

test.describe('Meaning check — keyboard, themes and small phones (FR-034, FR-072, FR-073, SC-013)', () => {
  test('a miss is answered with the keyboard alone', async ({ page }) => {
    await openChat(page, 'missed', 'missed')
    await box(page).focus()
    await page.keyboard.type(PART)
    await page.keyboard.press('Enter')

    await expect(button(page, 'Try again')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(box(page)).toBeFocused()
    await expect(send(page)).toBeEnabled()
    await page.keyboard.press('Enter')
    await expect(button(page, 'Try again')).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(button(page, 'Continue')).toBeFocused()
    await page.keyboard.press('Enter')

    await expect(card(page)).toContainText(SECOND.goal)
    await expect(box(page)).toBeFocused()
  })

  test('the mark, the feedback and the attempt can be read in both themes', async ({ page }) => {
    await openJudged(page, 'missed')

    for (const theme of ['light', 'dark']) {
      await page.evaluate((name) => document.documentElement.setAttribute('data-theme', name), theme)
      const pairs = [
        [mark(page), card(page)],
        [card(page).getByText('Nearly.'), card(page)],
        [attempt(page).getByText(PART), page.locator('main')],
      ]
      for (const [text, behind] of pairs) {
        // The mark's colour arrives with its line.
        await expect
          .poll(async () => {
            const color = await text.evaluate((element) => getComputedStyle(element).color)
            const background = await behind.evaluate((element) => getComputedStyle(element).backgroundColor)
            return contrastRatio(color, background)
          })
          .toBeGreaterThanOrEqual(TEXT_CONTRAST)
      }
    }
  })

  test('on a small phone with every hint open, all that matters is in sight', async ({ page }) => {
    await page.setViewportSize(PHONE)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const server = await openChat(page, 'misheard')
    const words = ['quiero', 'dos billetes', 'mañana'].map((word) => ({ word, meaning: `${word} (en)` }))
    Object.assign(server.goals[0], { hints_opened: 3, hints: { words, start: 'Quiero…', phrase: FULL } })

    await answer(page, PART)
    await expect(card(page)).toContainText(VERDICTS.misheard.feedback)

    const shown = [
      card(page).getByText('Say that you want'),
      card(page).getByText('Nearly.'),
      button(page, 'Try again'),
      button(page, 'Continue'),
      attempt(page).getByText(PART),
      box(page),
      send(page),
    ]
    for (const part of shown) await expect(part).toBeInViewport({ ratio: 1 })
    const hints = await card(page).getByRole('group', { name: 'Hints' }).boundingBox()
    expect(hints!.height).toBeGreaterThan(24)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(PHONE.width)
  })
})

test('Meaning check — nothing is cut on a small phone, whatever else is open (review of 6C)', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const server = await openChat(page)
  server.verdicts.push({
    ...VERDICTS.failed,
    feedback: `${VERDICTS.failed.feedback} Ollama is not running. Start it and try again.`,
  })
  await answer(page, PART)
  await failRoute(page, GUIDED_URLS.continue, ['lost'])
  await button(page, 'Continue').click()
  await expect(page.getByText('The connection was lost.').first()).toBeVisible()
  await page.getByRole('button', { name: 'Open expression helper' }).click()

  const parts = [
    ...[card(page).getByText('Say that you want'), box(page), send(page)],
    ...[button(page, 'Continue'), button(page, 'Retry')],
  ]
  for (const part of parts) await expect(part).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(PHONE.height)
  const inset = await card(page).evaluate((element) => {
    const edge = element.getBoundingClientRect()
    const goal = element.firstElementChild!.getBoundingClientRect()
    const buttons = element.lastElementChild!.getBoundingClientRect()
    return Math.max(goal.top - edge.top, edge.bottom - buttons.bottom)
  })
  // Only the border: the feedback must not show above the goal or under the buttons.
  expect(inset).toBeLessThanOrEqual(1)
  await card(page).getByText('Start it and try again.').scrollIntoViewIfNeeded()
  await expect(card(page).getByText('Say that you want')).toBeInViewport({ ratio: 1 })
})

test.describe('Meaning check — motion (G8.M, FR-071)', () => {
  test('the missing words gain their line over 600 ms', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await openJudged(page, 'missed')

    await expect(mark(page)).toHaveCSS('animation-name', 'motion-mark')
    await expect(mark(page)).toHaveCSS('animation-duration', '0.6s')
    await expect(mark(page)).toHaveCSS('text-decoration-style', 'wavy')
  })
})

for (const { where, viewport, repeats } of [
  // A window of 1280 by 720 has this much room then.
  { where: 'at 200% zoom', viewport: { width: 640, height: 360 }, repeats: 4 },
  { where: 'at 400% zoom', viewport: { width: 320, height: 256 }, repeats: 2 },
  { where: 'on a small phone', viewport: PHONE, repeats: 2 },
]) {
  test(`Meaning check — ${where}, Listen is all in sight when it gets focus, also under a goal of several lines`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const server = new GuidedServer().playTo(1)
    server.verdicts.push(VERDICTS.missed)
    const words = Array(3).fill({ word: 'dos billetes', meaning: 'two tickets' })
    const text = `${'Say that you want two tickets to Seville, and why you need them. '.repeat(repeats)}`.trim()
    Object.assign(server.goals[0], { text, hints_opened: 3, hints: { words, start: 'Quiero…', phrase: FULL } })
    await mockGuidedApis(page, server)
    await page.goto(GUIDED_URLS.page)
    await page.getByRole('button', { name: 'Redo', exact: true }).click()
    await answer(page, PART)
    await expect(button(page, 'Try again')).toBeFocused()

    await page.keyboard.press('Shift+Tab')
    await expect(button(page, 'Continue')).toBeFocused()
    await page.keyboard.press('Shift+Tab')

    const listen = button(page, 'Listen')
    await expect(listen).toBeFocused()
    const hidden = await listen.evaluate((element) => {
      const { left, top, width, height } = element.getBoundingClientRect()
      const rows = Array.from({ length: Math.floor(height) }, (_, row) => top + row + 0.5)
      return rows.filter((y) => !element.contains(document.elementFromPoint(left + width / 2, y))).length
    })
    expect(hidden).toBe(0)
  })
}
