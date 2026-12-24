import { createApp as createService } from '../server/app.ts'
import { Session } from '../server/learning.ts'
import { serve } from '../server/ssr.ts'

// Exercise the same HTTP listener and compiled React Router routes as production.
export function createApp(...args: Parameters<typeof createService>) {
  const app = createService(...args)
  let server: Awaited<ReturnType<typeof serve>> | undefined
  async function listen() {
    server ??= await serve(app, { host: '127.0.0.1', port: 0 })
    return 'http://127.0.0.1:' + server.port
  }
  async function request(path: string, init?: RequestInit) {
    const origin = await listen()
    return fetch(origin + path, init)
  }
  async function inject(input: string | { url: string; method: string; payload?: unknown }) {
    const { url, method, payload } =
      typeof input === 'string' ? { url: input, method: 'GET', payload: undefined } : input
    const response = await request(url, {
      method,
      headers: payload === undefined ? {} : { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const body = await response.text()
    return {
      body,
      statusCode: response.status,
      headers: Object.fromEntries(response.headers),
      json: () => JSON.parse(body),
    }
  }
  async function close() {
    if (server) await server.close()
    else await app.close()
    server = undefined
  }
  return { inject, listen, request, close, service: app }
}

export function createFixtureApp(...args: Parameters<typeof createService>) {
  const http = createApp(...args)
  const app = http.service
  if (!app.home().remotes.length) {
    app.saveRemote({ name: '客厅电视', icon: 'tv' })
    const remoteId = app.home().remotes[0].id
    for (const name of ['电源', '音量+']) {
      const session = new Session(1000)
      app.learning.sessions.set(session.id, session)
      session.finish('success', {
        deviceId: args[0][0].id,
        signal: { kind: 'raw', value: '客厅电视/' + name },
      })
      app.saveButton({ remoteId, name, sessionId: session.id })
    }
  }
  return http
}
