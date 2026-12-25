import { test, expect, type Page } from '@playwright/test'
import {
  borderColorOf,
  contrastRatio,
  episodeFixture,
  lineFixture,
  lineFrame,
  makeLineSseBody,
  makeMessageSseBody,
  mockChatApis,
  mockLineStream,
  mockLlmProviders,
  mockPodcastApis,
  mockSettings,
  mockTranscription,
  mockVoices,
  READY_RING,
  recordSpeech,
  stubMicrophone,
  leavePage,
} from './fixtures'

test.afterEach(({ page }) => leavePage(page))

const MISHEARD = 'This may have been misheard. Check it before you send.'
const ARRIVED = 'Your words are in the message box.'
const NOT_UNDERSTOOD = 'Could not understand audio. Please speak clearly and try again.'
const PHONE = { width: 360, height: 640 }
const TOUCH_TARGET = 44
const TEXT_CONTRAST = 4.5

const box = (page: Page) => page.getByRole('textbox', { name: 'Type a message' })
const sendButton = (page: Page) => page.getByRole('button', { name: 'Send message' })
const record = (page: Page) => page.getByRole('button', { name: 'Start recording' })
const stop = (page: Page) => page.getByRole('button', { name: 'Stop recording' })

/** Chat's message endpoint. Returns the bodies that were sent. */
async function mockMessages(page: Page) {
  const sent: Record<string, unknown>[] = []
  await page.route('/api/chat/1/message', (route) => {
    sent.push(route.request().postDataJSON())
    return route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
      body: makeMessageSseBody(10, ['Muy bien.'], 11),
    })
  })
  return sent
}

const switchReviewOff = (page: Page) =>
  page.route('/api/settings', (route) =>
    route.fulfill({ json: { ...mockSettings, review_before_sending: false } })
  )

async function openRoleplay(page: Page, { isReviewOn = true } = {}) {
  await stubMicrophone(page)
  await mockChatApis(page)
  if (!isReviewOn) await switchReviewOff(page)
  const sent = await mockMessages(page)
  const settings = page.waitForResponse('/api/settings')
  await page.goto('/chat/1')
  await settings
  await expect(box(page)).toBeEnabled()
  return sent
}

const EPISODE_OPENING = {
  message_id: 901,
  host_id: 11,
  content: '¡Bienvenidos! ¿Qué cocinaste?',
  invites_learner: true,
}
const HOST_REPLY = { message_id: 903, host_id: 11, content: '¡Qué rico!', invites_learner: true }

async function openEpisode(page: Page, { isReviewOn = true, canPass = false } = {}) {
  const episode = {
    ...episodeFixture(canPass ? 'panel' : 'one_host'),
    turn: 'learner',
    awaiting: null,
    can_pass: canPass,
    lines: [lineFixture(EPISODE_OPENING)],
  }
  await stubMicrophone(page)
  await mockPodcastApis(page, { episode })
  if (!isReviewOn) await switchReviewOff(page)
  const saved = { event: 'user_message_saved', message_id: 902 }
  const { requests } = await mockLineStream(page, 'message', [
    makeLineSseBody([saved, ...lineFrame(HOST_REPLY, 'learner')]),
  ])
  const settings = page.waitForResponse('/api/settings')
  await page.goto('/podcasts/episodes/57')
  await settings
  await expect(box(page)).toBeEnabled()
  return requests as Record<string, unknown>[]
}

test.describe('Review before sending — role-play (012 US1)', () => {
  test('the heard words wait in the box, with focus, and nothing is sent', async ({ page }) => {
    const sent = await openRoleplay(page)
    await mockTranscription(page, 'Quiero dos billones')

    await recordSpeech(page)

    await expect(box(page)).toHaveValue('Quiero dos billones')
    await expect(box(page)).toBeFocused()
    await expect(box(page)).toHaveCSS('box-shadow', READY_RING)
    await expect(page.getByText(ARRIVED)).toBeAttached()
    await expect(page.getByLabel('Your message')).toHaveCount(0)
    expect(sent).toEqual([])
  })

  test('Send gives the message box its own border back', async ({ page }) => {
    await openRoleplay(page)
    const before = await borderColorOf(box(page))
    await mockTranscription(page, 'Quiero dos billones')
    await recordSpeech(page)
    await expect.poll(() => borderColorOf(box(page))).not.toBe(before)

    await sendButton(page).click()

    await expect(page.getByText('Muy bien.')).toBeVisible()
    await expect(box(page)).toHaveValue('')
    expect(await borderColorOf(box(page))).toBe(before)
  })

  test('Send is the one more action, and sends the words as they now read', async ({ page }) => {
    const sent = await openRoleplay(page)
    await mockTranscription(page, 'Quiero dos billones')
    await recordSpeech(page)
    await expect(box(page)).toHaveValue('Quiero dos billones')
    await box(page).fill('Quiero dos billetes')

    await sendButton(page).click()

    await expect(page.getByText('Muy bien.')).toBeVisible()
    expect(sent).toEqual([
      {
        content: 'Quiero dos billetes',
        input_source: 'voice',
        transcription_confidence: 0.9,
        is_reviewed: true,
      },
    ])
    await expect(box(page)).toHaveValue('')
  })

  test('Enter sends too, without another click after Stop', async ({ page }) => {
    const sent = await openRoleplay(page)
    await mockTranscription(page, 'Quiero dos billetes')
    await recordSpeech(page)
    await expect(box(page)).toBeFocused()

    await page.keyboard.press('Enter')

    await expect(page.getByText('Muy bien.')).toBeVisible()
    expect(sent).toHaveLength(1)
  })

  test('the learner can clear the box, and then nothing can be sent', async ({ page }) => {
    const sent = await openRoleplay(page)
    await mockTranscription(page, 'Quiero dos billones')
    await recordSpeech(page)
    await expect(box(page)).toHaveValue('Quiero dos billones')

    await box(page).fill('')

    await expect(sendButton(page)).toBeDisabled()
    expect(sent).toEqual([])
  })

  test('recording again replaces the heard words, also after an edit', async ({ page }) => {
    const sent = await openRoleplay(page)
    await mockTranscription(page, 'Quiero dos billones')
    await recordSpeech(page)
    await expect(box(page)).toHaveValue('Quiero dos billones')
    await box(page).press('End')
    await box(page).pressSequentially(' por favor')
    await mockTranscription(page, 'Quiero dos billetes')

    await recordSpeech(page)

    await expect(box(page)).toHaveValue('Quiero dos billetes')
    expect(sent).toEqual([])
  })

  test('typed words are kept, before the heard ones, in every recording', async ({ page }) => {
    await openRoleplay(page)
    await box(page).fill('Hola,')
    await mockTranscription(page, 'quiero dos billones')
    await recordSpeech(page)
    await expect(box(page)).toHaveValue('Hola, quiero dos billones')
    await mockTranscription(page, 'quiero dos billetes')

    await recordSpeech(page)

    await expect(box(page)).toHaveValue('Hola, quiero dos billetes')
  })

  test('the note shows for unsure words only, and Send still works', async ({ page }) => {
    const sent = await openRoleplay(page)
    await mockTranscription(page, 'Quiero dos billones', 0.31)
    await recordSpeech(page)
    await expect(page.getByText(MISHEARD, { exact: true })).toBeVisible()

    await sendButton(page).click()

    await expect(page.getByText('Muy bien.')).toBeVisible()
    await expect(page.getByText(MISHEARD, { exact: true })).toHaveCount(0)
    expect(sent[0]).toMatchObject({ transcription_confidence: 0.31, is_reviewed: true })
    await mockTranscription(page, 'Quiero dos billetes')
    await recordSpeech(page)
    await expect(box(page)).toHaveValue('Quiero dos billetes')
    await expect(page.getByText(MISHEARD, { exact: true })).toHaveCount(0)
  })

  test('nothing heard: says so, keeps the box, and the learner can record again', async ({
    page,
  }) => {
    const sent = await openRoleplay(page)
    await box(page).fill('Hola,')
    await page.route('/api/audio/transcribe', (route) =>
      route.fulfill({ status: 422, json: { detail: NOT_UNDERSTOOD } })
    )

    await recordSpeech(page)

    await expect(page.getByRole('alert')).toContainText(NOT_UNDERSTOOD)
    await expect(box(page)).toHaveValue('Hola,')
    await expect(record(page)).toBeEnabled()
    expect(sent).toEqual([])
  })

  test('with review off, speech is sent on Stop, alone, and typed words stay', async ({ page }) => {
    const sent = await openRoleplay(page, { isReviewOn: false })
    await box(page).fill('Hola,')
    await mockTranscription(page, 'quiero dos billetes', 0.31)

    await recordSpeech(page)

    await expect(page.getByText('Muy bien.')).toBeVisible()
    expect(sent).toEqual([
      { content: 'quiero dos billetes', input_source: 'voice', transcription_confidence: 0.31 },
    ])
    await expect(box(page)).toHaveValue('Hola,')
    await expect(page.getByText(MISHEARD)).toHaveCount(0)
  })
})

test.describe('Review before sending — while recording (G5)', () => {
  const runningAnimations = (page: Page) =>
    page.evaluate(() =>
      document
        .getAnimations()
        .filter((animation) => animation.playState === 'running')
        .map((animation) => (animation as CSSAnimation).animationName ?? 'transition')
    )

  test('a red Stop button pulses, and moving bars take the place of the box', async ({ page }) => {
    await openRoleplay(page)

    await record(page).click()

    await expect(stop(page)).toBeVisible()
    await expect(record(page)).toHaveCount(0)
    await expect(page.getByRole('status', { name: 'Recording' })).toBeVisible()
    await expect(box(page)).toHaveCount(0)
    await expect(sendButton(page)).toBeDisabled()
    expect(await runningAnimations(page)).toEqual(expect.arrayContaining(['pulse', 'motion-wave']))
  })

  test('with reduced motion, the bars stay and stand still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openRoleplay(page)

    await record(page).click()

    await expect(page.getByRole('status', { name: 'Recording' })).toBeVisible()
    expect(await runningAnimations(page)).toEqual([])
  })
})

test.describe('Review before sending — podcasts (FR-011)', () => {
  test('works as in role-play: bars, waiting words, the note, a new recording and Send', async ({
    page,
  }) => {
    const sent = await openEpisode(page)
    await box(page).fill('Hola,')
    await mockTranscription(page, 'hice una tarde', 0.31)
    await record(page).click()
    await expect(page.getByRole('status', { name: 'Recording' })).toBeVisible()
    await expect(box(page)).toHaveCount(0)
    await stop(page).click()
    await expect(box(page)).toHaveValue('Hola, hice una tarde')
    await expect(box(page)).toBeFocused()
    await expect(page.getByText(MISHEARD, { exact: true })).toBeVisible()
    expect(sent).toEqual([])

    await mockTranscription(page, 'hice una tarta')
    await recordSpeech(page)
    await expect(box(page)).toHaveValue('Hola, hice una tarta')
    await expect(page.getByText(MISHEARD, { exact: true })).toHaveCount(0)
    await box(page).press('Enter')

    await expect(page.getByText('¡Qué rico!')).toBeVisible()
    expect(sent).toEqual([
      {
        content: 'Hola, hice una tarta',
        input_source: 'voice',
        transcription_confidence: 0.9,
        is_reviewed: true,
      },
    ])
    await expect(box(page)).toHaveValue('')
  })

  test('nothing heard: says so and keeps the box', async ({ page }) => {
    const sent = await openEpisode(page)
    await box(page).fill('Hola,')
    await mockTranscription(page, '  ')

    await recordSpeech(page)

    await expect(page.getByRole('alert')).toContainText(NOT_UNDERSTOOD)
    await expect(box(page)).toHaveValue('Hola,')
    expect(sent).toEqual([])
  })

  test('with review off, speech is sent on Stop, alone, and typed words stay', async ({ page }) => {
    const sent = await openEpisode(page, { isReviewOn: false })
    await box(page).fill('Hola,')
    await mockTranscription(page, 'hice una tarta', 0.31)

    await recordSpeech(page)

    await expect(page.getByText('¡Qué rico!')).toBeVisible()
    expect(sent).toEqual([
      { content: 'hice una tarta', input_source: 'voice', transcription_confidence: 0.31 },
    ])
    await expect(box(page)).toHaveValue('Hola,')
  })

  test('Pass drops the waiting words and sends none of them', async ({ page }) => {
    const sent = await openEpisode(page, { canPass: true })
    await mockLineStream(page, 'pass', [makeLineSseBody(lineFrame(HOST_REPLY, 'learner'))])
    await mockTranscription(page, 'hice una tarta')
    await recordSpeech(page)
    await expect(box(page)).toHaveValue('hice una tarta')

    await page.getByRole('button', { name: 'Pass' }).click()

    await expect(page.getByText('¡Qué rico!')).toBeVisible()
    await expect(box(page)).toHaveValue('')
    expect(sent).toEqual([])
  })

  for (const [name, action] of [
    ['Pass', 'pass'],
    ['End episode', 'end'],
  ]) {
    test(`${name} that fails keeps the waiting words`, async ({ page }) => {
      await openEpisode(page, { canPass: true })
      await page.route(`/api/podcasts/episodes/57/${action}`, (route) =>
        route.abort('connectionrefused')
      )
      await box(page).fill('Hice una tarta')

      await page.getByRole('button', { name, exact: true }).click()

      await expect(page.getByText('The connection was lost.')).toBeVisible()
      await expect(box(page)).toHaveValue('Hice una tarta')
    })
  }
})

test.describe('Review before sending — podcasts, when the hosts take the turn', () => {
  const WAITING = 'Your words are in the message box. You can send them on your next turn.'
  const jumpIn = (page: Page) => page.getByRole('button', { name: 'Jump in' })

  /** A saved message whose reply leaves the turn with the hosts. It arrives when released. */
  async function holdReplyOfTheHosts(page: Page) {
    const sent: Record<string, unknown>[] = []
    let release: () => void = () => {}
    const released = new Promise<void>((resolve) => (release = resolve))
    await page.route('/api/podcasts/episodes/57/message', async (route) => {
      sent.push(route.request().postDataJSON())
      await released
      const line = lineFixture({ ...HOST_REPLY, invites_learner: false })
      const turn = { turn: 'hosts', awaiting: 'continue' }
      return route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
        body: makeLineSseBody([
          { event: 'user_message_saved', message_id: 902 },
          { event: 'line', line, ...turn },
          { done: true, ...turn, can_jump_in: true, can_pass: false },
        ]),
      })
    })
    return { sent, release: () => release() }
  }

  test('with review off, typed words outlive the hosts turn', async ({ page }) => {
    await openEpisode(page, { isReviewOn: false })
    const reply = await holdReplyOfTheHosts(page)
    reply.release()
    await box(page).fill('Hola,')
    await mockTranscription(page, 'hice una tarta')

    await recordSpeech(page)

    await expect(page.getByText('¡Qué rico!')).toBeVisible()
    await expect(page.getByText(WAITING)).toBeVisible()
    await expect(box(page)).toHaveCount(0)
    await jumpIn(page).click()
    await expect(box(page)).toHaveValue('Hola,')
    expect(reply.sent).toHaveLength(1)
  })

  for (const isReviewOn of [true, false]) {
    test(`a recording outlives it, with its Stop button, review ${isReviewOn}`, async ({
      page,
    }) => {
      await openEpisode(page, { isReviewOn })
      const reply = await holdReplyOfTheHosts(page)
      await mockTranscription(page, 'con manzanas')
      await box(page).fill('Hice una tarta')
      await sendButton(page).click()
      await record(page).click()
      reply.release()
      await expect(page.getByText('¡Qué rico!')).toBeVisible()

      await stop(page).click()

      await expect(page.getByText(WAITING)).toBeVisible()
      await jumpIn(page).click()
      await expect(box(page)).toHaveValue('con manzanas')
      await expect(box(page)).toBeFocused()
      expect(reply.sent).toHaveLength(1)
    })
  }

  test('words that are still being heard outlive it', async ({ page }) => {
    await openEpisode(page)
    const reply = await holdReplyOfTheHosts(page)
    let hear: () => void = () => {}
    const heard = new Promise<void>((resolve) => (hear = resolve))
    await page.route('/api/audio/transcribe', async (route) => {
      await heard
      return route.fulfill({
        json: {
          text: 'con peras',
          detected_language: 'es',
          confidence: 0.9,
          is_low_confidence: false,
        },
      })
    })
    await box(page).fill('Hice una tarta')
    await sendButton(page).click()
    await recordSpeech(page)
    reply.release()
    await expect(page.getByText('¡Qué rico!')).toBeVisible()

    hear()

    await expect(page.getByText(WAITING)).toBeVisible()
    await jumpIn(page).click()
    await expect(box(page)).toHaveValue('con peras')
  })

  test('Pass during a recording switches the microphone off', async ({ page }) => {
    await openEpisode(page, { canPass: true })
    await mockLineStream(page, 'pass', [
      makeLineSseBody(lineFrame(HOST_REPLY, 'hosts', 'continue')),
    ])
    const track = await page.evaluateHandle(() => {
      const track = { isLive: true, stop: () => (track.isLive = false) }
      navigator.mediaDevices.getUserMedia = async () =>
        ({ getTracks: () => [track] }) as unknown as MediaStream
      return track
    })
    await record(page).click()
    await expect(stop(page)).toBeVisible()

    await page.getByRole('button', { name: 'Pass' }).click()

    await expect(page.getByText('¡Qué rico!')).toBeVisible()
    await expect(stop(page)).toHaveCount(0)
    expect(await track.evaluate(({ isLive }) => isLive)).toBe(false)
  })

  test('a message that was not sent keeps its words, and has no Retry', async ({ page }) => {
    await openEpisode(page)
    await page.route('/api/podcasts/episodes/57/message', (route) =>
      route.abort('connectionrefused')
    )
    await box(page).fill('Hice una tarta')
    await sendButton(page).click()

    await expect(
      page.getByText('The connection was lost. Your words are still in the message box.')
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Retry' })).toHaveCount(0)
    await expect(box(page)).toHaveValue('Hice una tarta')

    const reply = await holdReplyOfTheHosts(page)
    reply.release()
    await sendButton(page).click()
    await expect(page.getByText('¡Qué rico!')).toBeVisible()
  })
})

test.describe('Review before sending — keyboard, dark theme and small screens (FR-073)', () => {
  const colours = (page: Page, text: string) =>
    page.getByText(text, { exact: true }).evaluate((element) => {
      let behind: Element | null = element
      const isClear = (e: Element) => getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)'
      while (behind && isClear(behind)) behind = behind.parentElement
      return {
        text: getComputedStyle(element).color,
        behind: getComputedStyle(behind ?? document.body).backgroundColor,
      }
    })

  test('the whole turn works with the keyboard alone', async ({ page }) => {
    const sent = await openRoleplay(page)
    await mockTranscription(page, 'Quiero dos billones')
    await record(page).focus()
    await page.keyboard.press('Enter')
    await expect(stop(page)).toBeVisible()
    await stop(page).focus()
    await page.keyboard.press('Space')
    await expect(box(page)).toBeFocused()

    await page.keyboard.press('End')
    for (let letter = 0; letter < 'ones'.length; letter++) await page.keyboard.press('Backspace')
    await page.keyboard.type('etes')
    await page.keyboard.press('Tab')
    await expect(sendButton(page)).toBeFocused()
    await page.keyboard.press('Enter')

    await expect(page.getByText('Muy bien.')).toBeVisible()
    expect(sent[0]).toMatchObject({ content: 'Quiero dos billetes' })
  })

  test('the switch works with the keyboard', async ({ page }) => {
    await mockLlmProviders(page)
    await mockChatApis(page)
    await page.route('/api/settings/voices', (route) => route.fulfill({ json: mockVoices }))
    await page.goto('/settings')
    const reviewSwitch = page.getByRole('switch', { name: 'Review before sending' })
    await reviewSwitch.focus()

    await page.keyboard.press('Space')
    await expect(reviewSwitch).not.toBeChecked()

    await page.keyboard.press('Enter')
    await expect(reviewSwitch).toBeChecked()
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`the note can be read in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
      await openRoleplay(page)
      await mockTranscription(page, 'Quiero dos billones', 0.31)
      await recordSpeech(page)
      await expect(page.getByText(MISHEARD, { exact: true })).toBeVisible()

      const note = await colours(page, MISHEARD)

      expect(contrastRatio(note.text, note.behind)).toBeGreaterThanOrEqual(TEXT_CONTRAST)
    })
  }

  test('everything fits on a small phone, with full-size touch targets', async ({ page }) => {
    await page.setViewportSize(PHONE)
    await openRoleplay(page)
    await mockTranscription(page, 'Quiero dos billones', 0.31)
    await recordSpeech(page)
    await expect(page.getByText(MISHEARD, { exact: true })).toBeVisible()

    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
    expect(scrollWidth).toBeLessThanOrEqual(PHONE.width)
    for (const control of [record(page), box(page), sendButton(page)]) {
      const area = await control.boundingBox()
      expect(area!.height).toBeGreaterThanOrEqual(TOUCH_TARGET)
      expect(area!.width).toBeGreaterThanOrEqual(TOUCH_TARGET)
      expect(area!.x + area!.width).toBeLessThanOrEqual(PHONE.width)
      expect(area!.y + area!.height).toBeLessThanOrEqual(PHONE.height)
    }
  })

  test('the switch fits on a small phone', async ({ page }) => {
    await page.setViewportSize(PHONE)
    await mockLlmProviders(page)
    await mockChatApis(page)
    await page.route('/api/settings/voices', (route) => route.fulfill({ json: mockVoices }))
    await page.goto('/settings')

    const area = await page.getByRole('switch', { name: 'Review before sending' }).boundingBox()

    expect(area!.height).toBeGreaterThanOrEqual(TOUCH_TARGET)
    expect(area!.width).toBeGreaterThanOrEqual(TOUCH_TARGET)
    expect(area!.x + area!.width).toBeLessThanOrEqual(PHONE.width)
  })
})
