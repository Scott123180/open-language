// @vitest-environment node
// @ts-expect-error Node's types are not installed, and this feature adds no package.
import { createServer as createHttpServer } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'

type Answer = (response: {
  writeHead: (status: number, headers: object) => void
  write: (body: string) => void
  end: (body?: string) => void
  destroy: () => void
}) => void

const FRAME = 'data: {"token":"Hola"}\n\n'
const closers: (() => unknown)[] = []

/** A backend on a free port that answers as the test asks. Returns its address. */
const startBackend = async (answer: Answer): Promise<string> => {
  const backend = createHttpServer((_request: unknown, response: Parameters<Answer>[0]) =>
    answer(response)
  )
  await new Promise<void>((resolve) => backend.listen(0, '127.0.0.1', resolve))
  closers.push(() => backend.close())
  return `http://127.0.0.1:${backend.address().port}`
}

// Not the shared cache or port: a dev server that is already running needs those.
const OWN_CACHE = 'node_modules/.vite-proxy-test'
const OWN_PORT = 45173

/** The dev server as configured, in front of another backend. */
const startDevServer = async (target: string): Promise<string> => {
  const server: ViteDevServer = await createServer({
    logLevel: 'silent',
    cacheDir: OWN_CACHE,
    server: { port: OWN_PORT, host: '127.0.0.1', hmr: false, proxy: { '/api': { target } } },
    optimizeDeps: { noDiscovery: true },
  })
  closers.push(() => server.close())
  await server.listen()
  return server.resolvedUrls!.local[0]
}

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()))
})

describe('the dev server in front of a backend that fails (012)', () => {
  it('breaks the stream off when the backend dies in the middle of it', async () => {
    const backend = await startBackend((response) => {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.write(FRAME)
      setTimeout(() => response.destroy(), 50)
    })
    const url = await startDevServer(backend)

    const response = await fetch(`${url}api/chat/1/message`, { method: 'POST' })

    await expect(response.text()).rejects.toThrow()
  }, 5000)

  it('passes on that the backend cannot be reached', async () => {
    const url = await startDevServer('http://127.0.0.1:9')

    await expect(fetch(`${url}api/settings`)).rejects.toThrow()
  })

  it('leaves a stream that ends as it should alone', async () => {
    const backend = await startBackend((response) => {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.end(FRAME)
    })
    const url = await startDevServer(backend)

    const response = await fetch(`${url}api/chat/1/message`, { method: 'POST' })

    expect(await response.text()).toBe(FRAME)
  })
})
