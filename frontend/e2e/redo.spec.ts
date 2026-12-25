import { test, expect, type Page, type Route } from '@playwright/test'
import {
  borderColorOf,
  contrastRatio,
  emptyConversationFeedback,
  makeCorrectionSseBody,
  makeMessageSseBody,
  mockChatApis,
  mockConversation,
  mockFeedbackNote,
  mockSettings,
  mockTranscription,
  READY_RING,
  recordSpeech,
  stubMicrophone,
  summaryFixture,
  leavePage,
} from './fixtures'

test.afterEach(({ page }) => leavePage(page))

const PHONE = { width: 360, height: 640 }
const TOUCH_TARGET = 44
const TEXT_CONTRAST = 4.5
const REDOING = 'Redoing your last message'
const HELLO = 'Hola, dígame.'
const EARLIER = 'Buenos días.'
const WHERE = '¿Adónde va?'
const MISHEARD = 'Quiero dos billones'
const WRONG_ANSWER = '¡No tenemos tantos trenes!'
const FIXED = 'Quiero dos billetes'
const RIGHT_ANSWER = 'Muy bien. ¿Para qué día?'

interface SavedLine {
  id: number
  role: string
  content: string
}

const EXCHANGE: SavedLine[] = [
  { id: 5, role: 'assistant', content: HELLO },
  { id: 6, role: 'user', content: EARLIER },
  { id: 7, role: 'assistant', content: WHERE },
  { id: 8, role: 'user', content: MISHEARD },
  { id: 9, role: 'assistant', content: WRONG_ANSWER },
]

const redo = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true })
const cancel = (page: Page) => page.getByRole('button', { name: 'Cancel' })
const box = (page: Page) => page.getByRole('textbox', { name: 'Type a message' })
const sendButton = (page: Page) => page.getByRole('button', { name: 'Send message' })
const strip = (page: Page) => page.locator('footer').getByText(REDOING)
const own = (page: Page, text: string) =>
  page.getByRole('article', { name: 'Your message' }).filter({ hasText: text })
const line = (page: Page, text: string) => page.getByRole('article').filter({ hasText: text })
/** A line's opacity, with its surroundings: 1, or 0.45 while it is dimmed. */
const opacityOf = (page: Page, text: string) =>
  line(page, text).evaluate((element) => {
    let opacity = 1
    for (let at: Element | null = element; at; at = at.parentElement)
      opacity *= Number(getComputedStyle(at).opacity)
    return opacity
  })

const stream = (route: Route, body: string) =>
  route.fulfill({ status: 200, headers: { 'Content-Type': 'text/event-stream' }, body })

/** A server that replaces the exchange as the real one does: new ids, and the old lines gone. */
async function openChat(page: Page, { saved = EXCHANGE, status = 'active' } = {}) {
  let lines = saved
  let nextId = 20
  const sent: Record<string, unknown>[] = []
  await stubMicrophone(page)
  await mockChatApis(page)
  await page.route('/api/conversations/1', (route) =>
    route.fulfill({ json: { ...mockConversation, status } })
  )
  await page.route('/api/conversations/1/messages', (route) => route.fulfill({ json: lines }))
  await page.route('/api/chat/1/message', (route) => {
    const request = route.request().postDataJSON()
    sent.push(request)
    const kept = lines.filter(({ id }) => id < (request.replaces_message_id ?? Infinity))
    const [ownId, replyId] = [nextId++, nextId++]
    lines = [
      ...kept,
      { id: ownId, role: 'user', content: request.content },
      { id: replyId, role: 'assistant', content: RIGHT_ANSWER },
    ]
    return stream(route, makeMessageSseBody(ownId, ['Muy bien. ', '¿Para qué día?'], replyId))
  })
  await page.goto('/chat/1')
  await expect(page.getByText(saved[saved.length - 1].content)).toBeVisible()
  return { sent }
}

/** Holds the next answer to a message until the test releases it. */
async function holdAnswer(page: Page, answer: (route: Route) => Promise<void>) {
  let release: () => void = () => {}
  const released = new Promise<void>((resolve) => (release = resolve))
  await page.route('/api/chat/1/message', async (route) => {
    await released
    await answer(route)
  })
  return () => release()
}

async function sendFixed(page: Page) {
  await redo(page).click()
  await box(page).fill(FIXED)
  await sendButton(page).click()
}

const expectOldExchangeGone = async (page: Page) => {
  await expect(page.getByText(MISHEARD)).toHaveCount(0)
  await expect(page.getByText(WRONG_ANSWER)).toHaveCount(0)
}

test.describe('Redo — what is redone is in view (012 R4.1)', () => {
  test('the start of a long message, on a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 })
    const start = 'Empieza aquí.'
    const saved = EXCHANGE.map((saidLine) =>
      saidLine.role === 'user' ? { ...saidLine, content: `${start}\n${'Quiero dos billetes. '.repeat(30)}` } : saidLine
    )
    await openChat(page, { saved })

    await redo(page).click()

    await expect(page.locator('footer').getByText('Redoing your last message')).toBeVisible()
    const top = () =>
      page.evaluate(() => {
        const chat = document.querySelector('[aria-label="Chat messages"]')!.getBoundingClientRect()
        return document.querySelector('.motion-dim')!.getBoundingClientRect().top - chat.top
      })
    await expect.poll(top).toBeGreaterThanOrEqual(0)
    expect(await top()).toBeLessThan(200)
  })

  test('after Cancel the button that has focus, also above a long reply on a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 })
    // Scrolls at once, so that nothing moves after the look.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const saved = EXCHANGE.map((saidLine, index) =>
      index === EXCHANGE.length - 1 ? { ...saidLine, content: 'Hay muchos trenes a Sevilla. '.repeat(30) } : saidLine
    )
    await openChat(page, { saved })
    await redo(page).click()

    await page.getByRole('button', { name: 'Cancel' }).click()

    await expect(redo(page)).toBeFocused()
    await expect(redo(page)).toBeInViewport({ ratio: 1 })
  })
})

test.describe('Redo — when it is offered (012 FR-013, FR-014)', () => {
  test('only the latest message of the learner has it', async ({ page }) => {
    await openChat(page)

    await expect(redo(page)).toHaveCount(1)
    await expect(own(page, MISHEARD).getByRole('button', { name: 'Redo' })).toBeVisible()
  })

  test('not before the learner has said anything', async ({ page }) => {
    await openChat(page, { saved: EXCHANGE.slice(0, 1) })

    await expect(box(page)).toBeEnabled()
    await expect(redo(page)).toHaveCount(0)
  })

  test('not while a reply is arriving, and then on the new message', async ({ page }) => {
    await openChat(page)
    const release = await holdAnswer(page, (route) =>
      stream(route, makeMessageSseBody(30, ['Claro.'], 31))
    )
    await box(page).fill('Gracias')
    await sendButton(page).click()
    await expect(redo(page)).toHaveCount(0)

    release()

    await expect(own(page, 'Gracias').getByRole('button', { name: 'Redo' })).toBeVisible()
    await expect(redo(page)).toHaveCount(1)
  })

  test('not while recording, nor while the words are being heard', async ({ page }) => {
    await openChat(page)
    let hear: () => void = () => {}
    const heard = new Promise<void>((resolve) => (hear = resolve))
    await page.route('/api/audio/transcribe', async (route) => {
      await heard
      await route.fulfill({
        json: { text: 'Hola', detected_language: 'es', confidence: 0.9, is_low_confidence: false },
      })
    })

    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByRole('button', { name: 'Stop recording' })).toBeVisible()
    await expect(redo(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'Stop recording' }).click()
    await expect(page.getByRole('button', { name: 'Processing…' })).toBeVisible()
    await expect(redo(page)).toHaveCount(0)

    hear()
    await expect(redo(page)).toBeVisible()
  })

  test('not in a chat that has ended', async ({ page }) => {
    await openChat(page, { status: 'completed' })

    await expect(own(page, MISHEARD)).toBeVisible()
    await expect(redo(page)).toHaveCount(0)
  })

  test('not in Past Chats', async ({ page }) => {
    await page.route('/api/conversations', (route) => route.fulfill({ json: [mockConversation] }))
    await page.route('/api/podcasts/episodes', (route) => route.fulfill({ json: [] }))
    await page.route('/api/conversations/1/messages', (route) => route.fulfill({ json: EXCHANGE }))
    await page.goto('/history')
    await page.getByRole('button', { name: /coffee shop/i }).click()

    await expect(page.getByText(MISHEARD)).toBeVisible()
    await expect(redo(page)).toHaveCount(0)
  })
})

test.describe('Redo — redoing and Cancel (012 FR-015 to FR-018)', () => {
  test('the text returns to the box, and the old exchange stays, dimmed', async ({ page }) => {
    await openChat(page)

    await redo(page).click()

    await expect(box(page)).toHaveValue(MISHEARD)
    await expect(box(page)).toBeFocused()
    await expect(box(page)).toHaveCSS('box-shadow', READY_RING)
    await expect(strip(page)).toBeVisible()
    await expect(page.getByText('may have been misheard')).toHaveCount(0)
    await expect(redo(page)).toHaveCount(0)
    await expect.poll(() => opacityOf(page, MISHEARD)).toBeCloseTo(0.45)
    await expect.poll(() => opacityOf(page, WRONG_ANSWER)).toBeCloseTo(0.45)
    expect(await opacityOf(page, WHERE)).toBe(1)
  })

  test('Cancel gives the message box its own border back', async ({ page }) => {
    await openChat(page)
    const before = await borderColorOf(box(page))
    await redo(page).click()
    await expect.poll(() => borderColorOf(box(page))).not.toBe(before)

    await cancel(page).click()

    await expect(strip(page)).toHaveCount(0)
    expect(await borderColorOf(box(page))).toBe(before)
  })

  test('Cancel restores the exchange and the text that was not sent yet', async ({ page }) => {
    const { sent } = await openChat(page)
    await box(page).fill('Y también')
    await redo(page).click()
    await box(page).fill('something else')

    await cancel(page).click()

    await expect(box(page)).toHaveValue('Y también')
    await expect(strip(page)).toHaveCount(0)
    await expect(redo(page)).toBeFocused()
    expect(await opacityOf(page, MISHEARD)).toBe(1)
    expect(await opacityOf(page, WRONG_ANSWER)).toBe(1)
    expect(sent).toEqual([])
  })

  test('a new recording replaces all of the text, and can be checked first', async ({ page }) => {
    const { sent } = await openChat(page)
    await redo(page).click()
    await mockTranscription(page, FIXED, 0.31)

    await recordSpeech(page)

    await expect(box(page)).toHaveValue(FIXED)
    await expect(strip(page)).toBeVisible()
    await expect(
      page.locator('footer').getByText('This may have been misheard. Check it before you send.')
    ).toBeVisible()
    expect(sent).toEqual([])
    await sendButton(page).click()
    await expect(page.getByText(RIGHT_ANSWER)).toBeVisible()
    expect(sent).toMatchObject([
      { content: FIXED, input_source: 'voice', is_reviewed: true, replaces_message_id: 8 },
    ])
  })

  test('with review off, the new recording is the new version', async ({ page }) => {
    const { sent } = await openChat(page)
    await page.route('/api/settings', (route) =>
      route.fulfill({ json: { ...mockSettings, review_before_sending: false } })
    )
    const settings = page.waitForResponse('/api/settings')
    await page.reload()
    await settings
    await redo(page).click()
    await mockTranscription(page, FIXED)

    await recordSpeech(page)

    await expect(page.getByText(RIGHT_ANSWER)).toBeVisible()
    await expectOldExchangeGone(page)
    expect(sent).toMatchObject([{ content: FIXED, replaces_message_id: 8 }])
  })

  test('leaving during a redo leaves the old exchange as it was', async ({ page }) => {
    const { sent } = await openChat(page)
    await redo(page).click()

    await page.reload()

    await expect(redo(page)).toBeVisible()
    expect(await opacityOf(page, MISHEARD)).toBe(1)
    await expect(box(page)).toHaveValue('')
    expect(sent).toEqual([])
  })
})

test.describe('Redo — replacing the exchange (012 FR-019 to FR-024)', () => {
  test('the new version takes the place of the old, also after a reload', async ({ page }) => {
    const { sent } = await openChat(page)

    await sendFixed(page)

    await expect(page.getByText(RIGHT_ANSWER)).toBeVisible()
    await expectOldExchangeGone(page)
    await expect(strip(page)).toHaveCount(0)
    await expect(box(page)).toHaveValue('')
    for (const earlier of [HELLO, EARLIER, WHERE]) {
      await expect(page.getByText(earlier)).toBeVisible()
    }
    expect(sent).toMatchObject([{ content: FIXED, replaces_message_id: 8 }])

    await page.reload()

    await expect(own(page, FIXED).getByRole('button', { name: 'Redo' })).toBeVisible()
    await expectOldExchangeGone(page)
  })

  test('the new message can be redone too', async ({ page }) => {
    const { sent } = await openChat(page)
    await sendFixed(page)
    await expect(own(page, FIXED).getByRole('button', { name: 'Redo' })).toBeVisible()

    await redo(page).click()
    await expect(box(page)).toHaveValue(FIXED)
    await box(page).fill('Quiero tres billetes')
    await sendButton(page).click()

    await expect(own(page, 'Quiero tres billetes')).toBeVisible()
    await expect(page.getByText(FIXED)).toHaveCount(0)
    expect(sent.map((request) => request.replaces_message_id)).toEqual([8, 20])
  })

  test('while it is on its way, the strip stays without Cancel', async ({ page }) => {
    await openChat(page)
    const release = await holdAnswer(page, (route) =>
      stream(route, makeMessageSseBody(20, [RIGHT_ANSWER], 21))
    )
    await sendFixed(page)

    await expect(strip(page)).toBeVisible()
    await expect(cancel(page)).toHaveCount(0)
    await expect(line(page, MISHEARD)).toBeVisible()

    release()
    await expectOldExchangeGone(page)
  })

  test('an open Summary is replaced', async ({ page }) => {
    await openChat(page)
    let point = 'Pides dos billones.'
    let asked = 0
    await page.route('/api/conversations/1/summary', (route) => {
      asked += 1
      const points = [{ conversation_language: point, english: point }]
      return route.fulfill({ json: summaryFixture(1, points) })
    })
    await page.getByRole('button', { name: 'Summary' }).click()
    const panel = page.getByRole('region', { name: 'Conversation summary' })
    await expect(panel.getByText(point)).toBeVisible()
    point = 'Pides dos billetes.'
    const askedBefore = asked

    await sendFixed(page)

    await expect(panel.getByText('Pides dos billetes.')).toBeVisible()
    await expect(panel.getByText('Pides dos billones.')).toHaveCount(0)
    expect(asked).toBe(askedBefore + 1)
  })

  test('the old reply stops being read aloud', async ({ page }) => {
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = async function () {
        document.documentElement.dataset.sound = this.src
      }
      HTMLMediaElement.prototype.pause = function () {
        document.documentElement.dataset.sound = 'stopped'
      }
    })
    const sound = () => page.locator('html').getAttribute('data-sound')
    await openChat(page)
    const release = await holdAnswer(page, (route) =>
      stream(route, makeCorrectionSseBody(20, [mockFeedbackNote]))
    )
    await line(page, WRONG_ANSWER).getByRole('button', { name: 'Replay' }).click()
    await sendFixed(page)
    await expect.poll(sound).toContain('/api/audio/tts/9')

    release()

    await expect.poll(sound).toBe('stopped')
  })

  test('Strict mode: the old notes go, and the new version can be asked for again', async ({
    page,
  }) => {
    const oldNote = { ...mockFeedbackNote, id: 70, message_id: 8, explanation: 'The old note.' }
    await openChat(page)
    await page.route('/api/settings', (route) =>
      route.fulfill({ json: { ...mockSettings, correction_mode: 'strict' } })
    )
    await page.route('/api/corrections/conversations/1', (route) =>
      route.fulfill({
        json: { ...emptyConversationFeedback, awaiting_retry: true, feedback: [oldNote] },
      })
    )
    await page.route('/api/chat/1/message', (route) =>
      stream(
        route,
        makeCorrectionSseBody(20, [
          { ...mockFeedbackNote, id: 71, message_id: 20, explanation: 'The new note.' },
        ])
      )
    )
    await page.reload()
    await expect(page.getByText('The old note.')).toBeVisible()

    await sendFixed(page)

    await expect(page.getByText('The new note.')).toBeVisible()
    await expect(page.getByText('The old note.')).toHaveCount(0)
    await expect(box(page)).toHaveAttribute('placeholder', 'Try again…')
    await expect(redo(page)).toBeVisible()
  })
})

test.describe('Redo — when something fails (012 FR-025, FR-026, SC-005)', () => {
  const expectRedoStillOpen = async (page: Page) => {
    await expect(strip(page)).toBeVisible()
    await expect(cancel(page)).toBeVisible()
    await expect(box(page)).toHaveValue(FIXED)
    await expect(line(page, MISHEARD)).toBeVisible()
    await expect(line(page, WRONG_ANSWER)).toBeVisible()
  }

  test('a refused version keeps the old exchange, the text and the redo', async ({ page }) => {
    await openChat(page)
    const detail = 'A reply is still on its way. Wait for it to finish.'
    await page.route('/api/chat/1/message', (route) =>
      route.fulfill({ status: 409, json: { detail } })
    )

    await sendFixed(page)

    await expect(page.getByRole('alert')).toContainText(detail)
    await expectRedoStillOpen(page)
    await cancel(page).click()
    await expect(page.getByRole('alert')).toHaveCount(0)
    expect(await opacityOf(page, WRONG_ANSWER)).toBe(1)
  })

  test('a lost connection: the version was not sent', async ({ page }) => {
    await openChat(page)
    await page.route('/api/chat/1/message', (route) => route.abort('connectionreset'))

    await sendFixed(page)

    await expect(page.getByRole('alert')).toContainText(
      'Your new version was not sent. It is still in the message box.'
    )
    await expectRedoStillOpen(page)
  })

  test('a lost connection: Retry finds that it was sent after all', async ({ page }) => {
    await openChat(page)
    await page.route('/api/chat/1/message', (route) => route.abort('connectionreset'))
    await page.route('/api/conversations/1/messages', (route) => route.abort('connectionreset'))
    await sendFixed(page)
    await expect(page.getByRole('alert')).toContainText(
      'The connection was lost. Your words are still in the message box.'
    )
    await expectRedoStillOpen(page)
    const rewritten = [...EXCHANGE.slice(0, 3), { id: 20, role: 'user', content: FIXED }]
    await page.route('/api/conversations/1/messages', (route) => route.fulfill({ json: rewritten }))

    await page.getByRole('button', { name: 'Retry' }).click()

    await expect(own(page, FIXED).getByRole('button', { name: 'Redo' })).toBeVisible()
    await expectOldExchangeGone(page)
    await expect(box(page)).toHaveValue('')
    await expect(page.getByRole('alert')).toContainText('The connection was lost.')
    await expect(page.getByRole('button', { name: 'Retry' })).toHaveCount(0)
  })

  test('a lost connection: Cancel shows what the server has', async ({ page }) => {
    await openChat(page)
    await page.route('/api/chat/1/message', (route) => route.abort('connectionreset'))
    await page.route('/api/conversations/1/messages', (route) => route.abort('connectionreset'))
    await sendFixed(page)
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
    const rewritten = [...EXCHANGE.slice(0, 3), { id: 20, role: 'user', content: FIXED }]
    await page.route('/api/conversations/1/messages', (route) => route.fulfill({ json: rewritten }))

    await cancel(page).click()

    await expect(own(page, FIXED).getByRole('button', { name: 'Redo' })).toBeVisible()
    await expectOldExchangeGone(page)
    await expect(strip(page)).toHaveCount(0)
  })

  test('a lost ordinary message that was saved is shown, not left in the box', async ({ page }) => {
    await openChat(page)
    await page.route('/api/chat/1/message', (route) => route.abort('connectionreset'))
    const saved = [...EXCHANGE, { id: 20, role: 'user', content: 'Gracias' }]
    await page.route('/api/conversations/1/messages', (route) => route.fulfill({ json: saved }))
    await box(page).fill('Gracias')

    await sendButton(page).click()

    await expect(own(page, 'Gracias').getByRole('button', { name: 'Redo' })).toBeVisible()
    await expect(box(page)).toHaveValue('')
    await expect(page.getByRole('alert')).toContainText('The connection was lost.')
  })

  test('a failed reply: the new message stays, without half a reply, with Redo', async ({
    page,
  }) => {
    await openChat(page)
    const frames = [
      { event: 'user_message_saved', message_id: 20 },
      { token: 'Muy bi' },
      { error: 'The AI is not responding.' },
    ]
    await page.route('/api/chat/1/message', (route) =>
      stream(route, frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(''))
    )

    await sendFixed(page)

    await expect(page.getByRole('alert')).toContainText('The AI is not responding.')
    await expect(own(page, FIXED).getByRole('button', { name: 'Redo' })).toBeVisible()
    await expect(page.getByText('Muy bi')).toHaveCount(0)
    await expectOldExchangeGone(page)
  })
})

test.describe('Redo — motion, keyboard and small screens (012 FR-071 to FR-073)', () => {
  /** The name and length of every redo animation, as it starts. */
  const recordMotion = (page: Page) =>
    page.addInitScript(() => {
      document.addEventListener('animationstart', ({ target, animationName }) => {
        if (!/^motion-(dim|fold)$/.test(animationName)) return
        const { animationDuration } = getComputedStyle(target as Element)
        const root = document.documentElement
        root.dataset.motion = `${root.dataset.motion ?? ''}${animationName} ${animationDuration};`
      })
    })
  const motion = async (page: Page) =>
    [...new Set((await page.locator('html').getAttribute('data-motion'))?.split(';'))].filter(
      Boolean
    )

  test('the exchange fades in 150 ms and folds away in 250 ms', async ({ page }) => {
    await recordMotion(page)
    await openChat(page)

    await redo(page).click()
    await expect.poll(() => motion(page)).toEqual(['motion-dim 0.15s'])
    await box(page).fill(FIXED)
    await sendButton(page).click()

    await expect.poll(() => motion(page)).toEqual(['motion-dim 0.15s', 'motion-fold 0.25s'])
    await expectOldExchangeGone(page)
  })

  test('the opening, the replacement and Cancel work with the keyboard alone', async ({ page }) => {
    await openChat(page)
    await redo(page).focus()
    await page.keyboard.press('Enter')
    await expect(box(page)).toBeFocused()
    await expect(page.locator('[aria-live="polite"]').filter({ hasText: REDOING })).toBeAttached()

    await cancel(page).focus()
    await page.keyboard.press('Enter')
    await expect(redo(page)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(box(page)).toBeFocused()
    await page.keyboard.press('End')
    await page.keyboard.type(', por favor')
    await page.keyboard.press('Enter')

    await expect(own(page, `${MISHEARD}, por favor`)).toBeVisible()
    await expect(page.getByText(WRONG_ANSWER)).toHaveCount(0)
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`Redo and the strip can be read in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
      await openChat(page)
      const colours = (selector: string) =>
        page
          .locator(selector)
          .first()
          .evaluate((element) => {
            const isClear = (colour: string) => colour === 'rgba(0, 0, 0, 0)'
            let behind: Element = element
            while (behind.parentElement && isClear(getComputedStyle(behind).backgroundColor))
              behind = behind.parentElement
            return [getComputedStyle(element).color, getComputedStyle(behind).backgroundColor]
          })
      const [text, back] = await colours('button:text-is("Redo")')
      expect(contrastRatio(text, back)).toBeGreaterThanOrEqual(TEXT_CONTRAST)

      await redo(page).click()

      for (const selector of [`footer p:text-is("${REDOING}")`, 'button:text-is("Cancel")']) {
        const [colour, background] = await colours(selector)
        expect(contrastRatio(colour, background)).toBeGreaterThanOrEqual(TEXT_CONTRAST)
      }
    })
  }

  test('everything fits on a small phone, with full-size touch targets', async ({ page }) => {
    await page.setViewportSize(PHONE)
    await openChat(page)
    const redoSize = await redo(page).boundingBox()
    expect(redoSize!.height).toBeGreaterThanOrEqual(TOUCH_TARGET)
    await redo(page).click()

    const cancelSize = await cancel(page).boundingBox()
    expect(cancelSize!.height).toBeGreaterThanOrEqual(TOUCH_TARGET)
    expect(cancelSize!.width).toBeGreaterThanOrEqual(TOUCH_TARGET)
    for (const part of [strip(page), box(page), sendButton(page)]) {
      await expect(part).toBeInViewport({ ratio: 1 })
    }
    const isWider = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    )
    expect(isWider).toBe(false)
  })
})
