import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  attemptFrom,
  LineFailedError,
  checkAgain,
  continueAsSaid,
  dropAttempt,
  openHints,
  phraseSpeech,
  prepareGoal,
  readGuided,
  RefusedError,
  resumeGuided,
  sendAttempt,
  streamPartnerLine,
  swapGoal,
} from './guidedApi'

const STATE = { next_step: 'answer', state_number: 3 }

const stubFetch = (response: Response | Error) => {
  const mock = vi.fn<[string, RequestInit | undefined], Promise<Response>>(async () => {
    if (response instanceof Error) throw response
    return response
  })
  vi.stubGlobal('fetch', mock)
  return mock
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

const stream = (...frames: unknown[]) =>
  new Response(frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(''))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('guidedApi — what to do with an attempt', () => {
  it.each([
    ['checks it again', checkAgain, 'POST', '/check'],
    ['lets it stand as said', continueAsSaid, 'POST', '/continue'],
    ['drops it', dropAttempt, 'DELETE', ''],
  ] as const)('%s', async (_name, ask, method, end) => {
    const mock = stubFetch(json(STATE))

    expect(await ask(7, 'a1')).toEqual(STATE)

    const [url, init] = mock.mock.calls[0]
    expect([url, init?.method]).toEqual([`/api/guided/7/attempts/a1${end}`, method])
  })
})

describe('guidedApi — hints', () => {
  it('opens them up to a number', async () => {
    const mock = stubFetch(json(STATE))

    expect(await openHints(7, 5, 2)).toEqual(STATE)

    const [url, init] = mock.mock.calls[0]
    expect([url, init?.method]).toEqual(['/api/guided/7/goals/5/hints', 'POST'])
    expect(JSON.parse(init?.body as string)).toEqual({ opened: 2 })
  })

  it('asks for another goal in the place of the one that shows', async () => {
    const mock = stubFetch(json(STATE))

    expect(await swapGoal(7, 5)).toEqual(STATE)

    const [url, init] = mock.mock.calls[0]
    expect([url, init?.method]).toEqual(['/api/guided/7/goal/swap', 'POST'])
    expect(JSON.parse(init?.body as string)).toEqual({ goal_id: 5 })
  })

  it('knows where the full phrase can be heard', () => {
    expect(phraseSpeech(7, 5)).toBe('/api/guided/7/goals/5/speech')
  })
})

describe('guidedApi — the state', () => {
  it.each([
    ['resumes', resumeGuided, 'POST', '/api/guided/7/resume'],
    ['reads', readGuided, 'GET', '/api/guided/7'],
    ['asks for the goal', prepareGoal, 'POST', '/api/guided/7/goal'],
  ])('%s', async (_name, request, method, url) => {
    const mock = stubFetch(json(STATE))

    expect(await request(7)).toEqual(STATE)

    expect(mock).toHaveBeenCalledWith(url, expect.objectContaining({ method }))
  })

  it('reports a refusal with its status and the words of the server', async () => {
    stubFetch(json({ detail: 'Ollama is not running.' }, 503))

    const refusal = await prepareGoal(7).catch((error: unknown) => error)

    expect(refusal).toBeInstanceOf(RefusedError)
    expect(refusal).toMatchObject({ status: 503, message: 'Ollama is not running.' })
  })

  it('does not take a lost connection for a refusal', async () => {
    stubFetch(new TypeError('Failed to fetch'))

    await expect(readGuided(7)).rejects.not.toBeInstanceOf(RefusedError)
  })
})

describe('guidedApi — an attempt', () => {
  it('sends what was said, with its id and the round', async () => {
    const mock = stubFetch(json(STATE))

    await sendAttempt(7, {
      attempt_id: 'a1',
      round: 2,
      content: 'Dos billetes',
      input_source: 'voice',
      transcription_confidence: 0,
      is_reviewed: true,
    })

    const [url, init] = mock.mock.lastCall!
    expect(url).toBe('/api/guided/7/attempts')
    expect(JSON.parse(init!.body as string)).toEqual({
      attempt_id: 'a1',
      round: 2,
      content: 'Dos billetes',
      input_source: 'voice',
      transcription_confidence: 0,
      is_reviewed: true,
    })
  })

  it('gives each attempt an id of its own that the server accepts', () => {
    const turn = { content: 'Hola', inputSource: 'keyboard' as const }

    const first = attemptFrom(turn, 4)
    const second = attemptFrom(turn, 4)

    expect(first).toMatchObject({ content: 'Hola', input_source: 'keyboard', round: 4 })
    expect(first.attempt_id).not.toBe(second.attempt_id)
    expect(first.attempt_id).toMatch(/^\S{16,36}$/)
  })
})

describe('guidedApi — a partner line', () => {
  it('hands over each token and returns the end', async () => {
    const mock = stubFetch(
      stream({ token: 'Muy ' }, { token: 'bien.' }, { done: true, message_id: 9 })
    )
    const tokens: string[] = []

    const end = await streamPartnerLine(7, 'reply', (token) => tokens.push(token))

    expect(mock).toHaveBeenCalledWith('/api/chat/7/reply', { method: 'POST' })
    expect(tokens).toEqual(['Muy ', 'bien.'])
    expect(end.message_id).toBe(9)
  })

  it('fails with the words of the provider', async () => {
    stubFetch(stream({ token: 'Muy ' }, { error: 'Ollama is not running.' }))

    const failure = await streamPartnerLine(7, 'open', () => {}).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(LineFailedError)
    expect(failure).toMatchObject({ message: 'Ollama is not running.' })
  })

  it('reports a refusal with its status', async () => {
    stubFetch(json({ detail: 'There is no message to answer.' }, 409))

    await expect(streamPartnerLine(7, 'reply', () => {})).rejects.toMatchObject({ status: 409 })
  })

  it('takes a stream that stops early for a lost connection', async () => {
    stubFetch(stream({ token: 'Muy ' }))

    const failure = await streamPartnerLine(7, 'reply', () => {}).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(Error)
    expect(failure).not.toBeInstanceOf(LineFailedError)
    expect(failure).not.toBeInstanceOf(RefusedError)
  })
})
