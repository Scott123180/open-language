import { test, expect, type Page } from '@playwright/test'
import {
  failRoute,
  GUIDED_REDONE,
  GUIDED_OTHER_GOALS,
  GUIDED_SCRIPT,
  GUIDED_URLS,
  GuidedServer,
  leavePage,
  mockGuidedApis,
  mockTranscription,
  recordSpeech,
  stubMicrophone,
  VERDICTS,
} from './fixtures'

test.afterEach(({ page }) => leavePage(page))

const SIZES = [
  { width: 360, height: 640 },
  { width: 1280, height: 720 },
]
const [FIRST, SECOND] = GUIDED_SCRIPT
const WORDS = 'Quiero dos billetes a Sevilla.'
const HINTS = {
  words: [
    { word: 'quiero', meaning: 'I want' },
    { word: 'dos billetes', meaning: 'two tickets' },
    { word: 'mañana por la mañana', meaning: 'tomorrow morning' },
  ],
  start: 'Quiero dos billetes…',
  phrase: 'Quiero dos billetes a Sevilla para mañana por la mañana.',
}
const HINT_FAILED = 'The hint could not be loaded. Please try again.'
type Found = keyof typeof VERDICTS

const card = (page: Page) => page.getByRole('region', { name: 'Goal' })
const box = (page: Page) => page.getByRole('textbox', { name: 'Type a message' })
const HINTS_URL = /\/goals\/\d+\/hints$/
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const neverAnswer = (page: Page, url: string) => page.route(url, () => {})

async function say(page: Page, words = WORDS) {
  await box(page).fill(words)
  await page.keyboard.press('Enter')
}

/** Opens a chat after `turns` answers, with so many hints open at each goal. */
async function open(page: Page, turns: number, hints: number, ...found: Found[]) {
  const server = new GuidedServer().playTo(turns)
  for (const goal of server.goals)
    Object.assign(goal, {
      hints_opened: hints,
      hints: {
        words: hints > 0 ? HINTS.words : [],
        start: hints > 1 ? HINTS.start : null,
        phrase: hints > 2 ? HINTS.phrase : null,
      },
    })
  server.verdicts.push(...found.map((name) => VERDICTS[name]))
  await stubMicrophone(page)
  await mockGuidedApis(page, server)
  await page.goto(GUIDED_URLS.page)
  await expect(card(page)).toContainText(GUIDED_SCRIPT[turns].goal)
}

async function openRedo(page: Page, hints: number, ...found: Found[]) {
  await open(page, 1, hints, ...found)
  await press(page, 'Redo')
  await expect(card(page)).toContainText(FIRST.goal)
}

/** Opens a new chat, in which the partner has said nothing yet. */
async function openNew(page: Page) {
  await stubMicrophone(page)
  await mockGuidedApis(page)
}

/** The first words of a line, and never the rest. A mocked route can only answer all at once. */
const startLine = (page: Page, url: string, words: string) =>
  page.addInitScript(
    ([path, frame]) => {
      const realFetch = window.fetch
      window.fetch = (input, init) => {
        if (!String(input).endsWith(path)) return realFetch(input, init)
        const body = new ReadableStream({ start: (stream) => stream.enqueue(new TextEncoder().encode(frame)) })
        return Promise.resolve(new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }))
      }
    },
    [url, `data: ${JSON.stringify({ token: words })}\n\n`],
  )

interface Scene {
  name: string
  reach: (page: Page) => Promise<unknown>
  /** What tells that the state is there. */
  shows: string
  /** The first one, or null while there is none. */
  goal?: string | null
  isRecording?: boolean
}

const SCENES: Scene[] = [
  {
    name: 'the conversation is started',
    reach: async (page) => {
      await openNew(page)
      await neverAnswer(page, GUIDED_URLS.open)
      await page.goto(GUIDED_URLS.page)
    },
    shows: 'Starting the conversation…',
    goal: null,
  },
  {
    name: 'the conversation could not be started',
    reach: async (page) => {
      await openNew(page)
      await failRoute(page, GUIDED_URLS.open, [{ status: 503, detail: 'Ollama is not running. Start it and try again.' }])
      await page.goto(GUIDED_URLS.page)
    },
    shows: 'Ollama is not running. Start it and try again.',
    goal: null,
  },
  {
    name: 'the next goal is prepared',
    reach: async (page) => {
      await openNew(page)
      await neverAnswer(page, GUIDED_URLS.goal)
      await page.goto(GUIDED_URLS.page)
    },
    shows: 'Preparing your next goal…',
    goal: null,
  },
  {
    name: 'G13, a goal that could not be loaded',
    reach: async (page) => {
      await openNew(page)
      await failRoute(page, GUIDED_URLS.goal, [{ status: 502, detail: 'The answer could not be used.' }])
      await page.goto(GUIDED_URLS.page)
    },
    shows: 'Your next goal could not be loaded. The conversation is saved.',
    goal: null,
  },
  {
    name: 'a reply that arrives',
    reach: async (page) => {
      await startLine(page, GUIDED_URLS.reply, 'Muy bien. Hay un')
      await open(page, 0, 3)
      await say(page)
      await expect(card(page)).toHaveCount(0)
    },
    shows: 'Muy bien. Hay un',
    goal: null,
  },
  { name: 'G1, a goal', reach: (page) => open(page, 0, 0), shows: 'Something else' },
  { name: 'G2, key words', reach: (page) => open(page, 0, 1), shows: 'two tickets' },
  { name: 'G3, how it starts', reach: (page) => open(page, 0, 2), shows: 'It could start:' },
  { name: 'G4, the full phrase', reach: (page) => open(page, 0, 3), shows: 'One way to say it' },
  {
    name: 'a hint that is prepared',
    reach: async (page) => {
      await open(page, 0, 2)
      await neverAnswer(page, HINTS_URL)
      await press(page, 'Next hint: full phrase')
    },
    shows: 'Preparing a hint…',
  },
  {
    name: 'a hint that could not be prepared',
    reach: async (page) => {
      await open(page, 0, 2)
      await failRoute(page, HINTS_URL, [{ status: 502, detail: HINT_FAILED }])
      await press(page, 'Next hint: full phrase')
    },
    shows: HINT_FAILED,
  },
  {
    name: 'G5, recording, with every hint open',
    reach: async (page) => {
      await open(page, 0, 3)
      await press(page, 'Start recording')
    },
    shows: 'One way to say it',
    isRecording: true,
  },
  {
    name: 'G6, unsure words, with every hint open',
    reach: async (page) => {
      await open(page, 0, 3)
      await mockTranscription(page, WORDS, 0.2)
      await recordSpeech(page)
    },
    shows: 'This may have been misheard.',
  },
  {
    name: 'G7, checking',
    reach: async (page) => {
      await open(page, 0, 3)
      await neverAnswer(page, GUIDED_URLS.attempts)
      await say(page)
    },
    shows: 'Checking your meaning…',
  },
  ...(['missed', 'misheard', 'native', 'failed'] as const).map((found) => ({
    name: `G8, ${found}, with every hint open`,
    reach: async (page: Page) => {
      await open(page, 0, 3, found)
      await say(page)
    },
    shows: 'Continue',
  })),
  {
    name: 'G9, trying again',
    reach: async (page) => {
      await open(page, 0, 3, 'missed')
      await say(page)
      await press(page, 'Try again')
    },
    shows: 'One way to say it',
  },
  {
    name: 'G10, a goal that was met',
    reach: async (page) => {
      await open(page, 0, 3)
      await neverAnswer(page, GUIDED_URLS.reply)
      await say(page)
    },
    shows: 'Got it across',
  },
  {
    name: 'G11, the next goal',
    reach: (page) => open(page, 1, 0),
    shows: 'Redo',
    goal: SECOND.goal,
  },
  {
    name: 'G12, another goal',
    reach: async (page) => {
      await open(page, 0, 1)
      await press(page, 'Something else')
    },
    shows: GUIDED_OTHER_GOALS[0],
    goal: GUIDED_OTHER_GOALS[0],
  },
  {
    name: 'G12, another goal is looked for, with every hint open',
    reach: async (page) => {
      await open(page, 0, 3)
      await neverAnswer(page, GUIDED_URLS.swap)
      await press(page, 'Something else')
    },
    shows: 'Finding something else…',
  },
  {
    name: 'G12, no other goal, with every hint open',
    reach: async (page) => {
      await open(page, 0, 3)
      await failRoute(page, GUIDED_URLS.swap, [{ status: 502, detail: '' }])
      await press(page, 'Something else')
    },
    shows: 'Another goal could not be loaded.',
  },
  {
    name: 'an unknown state, with every hint open',
    reach: async (page) => {
      await open(page, 0, 3)
      await failRoute(page, GUIDED_URLS.attempts, ['lost'])
      await failRoute(page, GUIDED_URLS.state, ['lost'])
      await say(page)
    },
    shows: 'Your words are still in the message box.',
  },
  {
    name: 'R4, a redo with every hint open',
    reach: (page) => openRedo(page, 3),
    shows: 'Redoing your last message',
  },
  {
    name: 'R4, a redo that is recorded',
    reach: async (page) => {
      await openRedo(page, 3)
      await press(page, 'Start recording')
    },
    shows: 'Redoing your last message',
    isRecording: true,
  },
  {
    name: 'R4, a redo with unsure words',
    reach: async (page) => {
      await openRedo(page, 3)
      await mockTranscription(page, WORDS, 0.2)
      await recordSpeech(page)
    },
    shows: 'This may have been misheard.',
  },
  {
    name: 'R4, a redo that is checked',
    reach: async (page) => {
      await openRedo(page, 3)
      await neverAnswer(page, GUIDED_URLS.attempts)
      await say(page)
    },
    shows: 'Checking your meaning…',
  },
  {
    name: 'R4, a redo that was missed, with every hint open',
    reach: async (page) => {
      await openRedo(page, 3, 'misheard')
      await say(page)
    },
    shows: 'Continue',
  },
  {
    name: 'R4, a redo that could not be checked, with every hint open',
    reach: async (page) => {
      await openRedo(page, 3, 'failed')
      await say(page)
    },
    shows: VERDICTS.failed.feedback,
  },
  {
    name: 'R5, a new version that took the place of the old one',
    reach: async (page) => {
      await openRedo(page, 3)
      await say(page)
    },
    shows: GUIDED_REDONE.line,
    goal: GUIDED_REDONE.goal,
  },
]

/** How far anything can be scrolled sideways, or the page at all. */
const overflow = (page: Page) =>
  page.evaluate(() => {
    const beside = ({ scrollWidth, clientWidth }: Element) => scrollWidth - clientWidth
    const root = document.documentElement
    const parts = [root, ...Array.from(document.querySelectorAll('main, main > section, main > section *'))]
    const boxes = parts.filter((part) => /auto|scroll/.test(getComputedStyle(part).overflowX) || part === root)
    return { sideways: Math.max(...boxes.map(beside)), down: root.scrollHeight - root.clientHeight }
  })

test.describe('Guided practice — every state fits (012 T154: FR-034, SC-013)', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })

  for (const { name, reach, shows, goal = FIRST.goal, isRecording = false } of SCENES) {
    test(name, async ({ page }) => {
      await page.setViewportSize(SIZES[0])
      await reach(page)
      await expect(page.locator('main').getByText(shows).first()).toBeVisible()
      const goalText = card(page).getByText('You want to say').locator('xpath=following-sibling::p')
      // Without a goal, what stands in its place matters: a message with its Retry, or a line.
      const inPlace = page.locator('main').getByText(shows).first()
      const retry = card(page).getByRole('button', { name: 'Retry' })
      const field = isRecording ? page.getByRole('status', { name: 'Recording' }) : box(page)

      // In one theme: colours change no size.
      for (const size of SIZES) {
        await page.setViewportSize(size)

        if (goal === null) await expect(goalText).toHaveCount(0)
        else await expect(goalText).toHaveText(goal)
        const parts = [goal === null ? inPlace : goalText, field, ...(await retry.all())]
        for (const part of parts) await expect(part).toBeInViewport({ ratio: 1 })
        expect(await overflow(page)).toEqual({ sideways: 0, down: 0 })
      }
    })
  }
})
