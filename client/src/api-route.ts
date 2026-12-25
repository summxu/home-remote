import type { Route } from './+types/api-route'
import type { Session } from '../../server/learning.ts'

function events(session: Session, signal: AbortSignal) {
  const encoder = new TextEncoder()
  let dispose = () => {}
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      function end() {
        dispose()
        controller.close()
      }
      function publish() {
        controller.enqueue(encoder.encode('data: ' + JSON.stringify(session.snapshot()) + '\n\n'))
        if (session.phase !== 'waiting') end()
      }
      dispose = () => {
        session.events.off('change', publish)
        signal.removeEventListener('abort', end)
      }
      if (signal.aborted) return end()
      session.events.on('change', publish)
      signal.addEventListener('abort', end, { once: true })
      publish()
    },
    cancel() {
      dispose()
    },
  })
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' },
  })
}

function failure(message: string, status: number) {
  return Response.json({ message }, { status })
}
async function json(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
    throw failure('需要 JSON 请求体', 415)
  const reader = request.body?.getReader()
  if (!reader) throw failure('缺少请求参数', 400)
  const decoder = new TextDecoder()
  let size = 0,
    text = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 16384) {
      await reader.cancel()
      throw failure('请求过大', 413)
    }
    text += decoder.decode(value, { stream: true })
  }
  try {
    const body = JSON.parse(text + decoder.decode())
    if (body && typeof body === 'object' && !Array.isArray(body)) return body
  } catch {}
  throw failure('请求参数有误', 400)
}

async function dispatch({
  request,
  context: { app },
  params: { resource, id, operation },
}: Route.LoaderArgs | Route.ActionArgs) {
  const method = request.method
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin) return failure('仅允许同源访问', 403)
  if (resource === 'learning') {
    if (method === 'POST' && id === 'start' && !operation) return app.learning.start()
    if (id && method === 'POST' && operation === 'stop') return app.stop(id)
    if (id && method === 'POST' && operation === 'test')
      return app.learning.send(app.learning.result(id))
    if (id && method === 'GET' && operation === 'events')
      return events(app.learning.get(id), request.signal)
  }
  if (resource === 'buttons' && method === 'POST' && id && operation === 'send')
    return app.sendButton(id)
  if (resource === 'vacuum' && !operation) {
    if (method === 'GET' && id === 'suction') return app.readSuction()
    if (method === 'POST' && id === 'execute') return app.controlVacuum((await json(request)).action)
  }
  if (!operation) {
    if (method === 'GET' && !id) {
      if (resource === 'remotes') return app.home()
      if (resource === 'schedules') return app.tasks.snapshot()
    }
    if ((method === 'POST' && !id) || (method === 'PUT' && id)) {
      const body = await json(request)
      if (resource === 'remotes') return app.saveRemote(body, id)
      if (resource === 'buttons') return app.saveButton(body, id)
      if (resource === 'schedules') return app.tasks.save(body, id)
    }
    if (method === 'PATCH' && id && resource === 'schedules')
      return app.tasks.toggle(id, (await json(request)).enabled)
    if (method === 'DELETE' && id) {
      if (resource === 'remotes') return app.removeRemote(id)
      if (resource === 'buttons') return app.removeButton(id)
      if (resource === 'schedules') return app.tasks.remove(id)
    }
  }
  return failure('接口不存在', 404)
}

async function handle(args: Route.LoaderArgs | Route.ActionArgs) {
  try {
    const result = await dispatch(args)
    return result instanceof Response ? result : Response.json(result)
  } catch (error) {
    if (error instanceof Response) return error
    if (error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number')
      return failure(error.message, error.statusCode)
    console.error(error)
    return failure('服务异常，请重试', 500)
  }
}
export { handle as loader, handle as action }
