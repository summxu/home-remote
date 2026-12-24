import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { createApp } from './http.ts'
import {
  MockInfrared,
  type Device,
  type InfraredProvider,
  type Signal,
} from '../server/providers/infrared.ts'
import { LearningService } from '../server/learning.ts'
import { infraredDevices } from '../server/config/infrared.ts'

const devices = infraredDevices.map((d) => ({ ...d, accessSecret: 'test-only-secret' }))
class Fake implements InfraredProvider {
  heard: string[] = []
  stopped: string[] = []
  sent: string[] = []
  winner = devices[1].id
  async learn(d: Device, abort: AbortSignal): Promise<Signal> {
    this.heard.push(d.id)
    abort.addEventListener('abort', () => this.stopped.push(d.id))
    if (this.winner !== d.id) await wait(500, null, { signal: abort })
    return { kind: 'mock', value: 'signal-' + d.id }
  }
  async send(d: Device, signal: Signal) {
    this.sent.push(d.id + '/' + signal.value)
    if (d.offline) throw new Error('offline')
  }
}

test('all devices learn, first valid reply wins, no later overwrite or parallel task', async () => {
  const provider = new Fake()
  const learning = new LearningService(devices, provider)
  const { id } = learning.start()
  assert.throws(() => learning.start(), /已有学习任务/)
  assert.deepEqual(
    provider.heard,
    devices.map((d) => d.id),
  )
  await wait(5)
  assert.deepEqual(provider.stopped, provider.heard)
  assert.equal(learning.result(id).deviceId, devices[1].id)
  await learning.send(learning.result(id))
  assert.deepEqual(provider.sent, ['ir_002/signal-ir_002'])
})

test('simultaneous replies produce one winner and one send, even if that device is offline', async () => {
  const provider = new Fake()
  provider.learn = async (d) => ({ kind: 'mock', value: d.id })
  const learning = new LearningService(
    devices.map((d) => ({ ...d, offline: true })),
    provider,
  )
  const { id } = learning.start()
  await wait(2)
  assert.equal(learning.result(id).deviceId, devices[0].id)
  await assert.rejects(learning.send(learning.result(id)), /发送失败/)
  assert.deepEqual(provider.sent, ['ir_001/ir_001'])
})

test('offline devices, timeout, cancellation, and late replies', async () => {
  const mixed = devices.map((d, i) => ({ ...d, offline: i !== 2 }))
  const learning = new LearningService(mixed, new MockInfrared(() => 1), 200)
  const { id } = learning.start()
  await wait(8)
  assert.equal(learning.result(id).deviceId, mixed[2].id)
  assert.equal(learning.get(id).offline.size, 2)
  const failed = new LearningService(mixed.slice(0, 2), new MockInfrared())
  const empty = failed.start()
  await wait(1)
  assert.equal(failed.get(empty.id).phase, 'failed')
  const slow = new LearningService(devices, new MockInfrared(() => 100), 8)
  const timed = slow.start()
  await wait(20)
  assert.equal(slow.get(timed.id).phase, 'timeout')
  const cancelled = slow.start()
  slow.get(cancelled.id).finish('cancelled')
  await wait(5)
  assert.equal(slow.get(cancelled.id).phase, 'cancelled')
  assert.throws(() => slow.result(cancelled.id))
  await assert.rejects(
    slow.send({ deviceId: 'removed', signal: { kind: 'mock', value: 'abc' } }),
    /已移除/,
  )
})

test('learning streams waiting and cancellation before closing the connection', async (t) => {
  const app = createApp(devices, new MockInfrared(() => 30000), ':memory:')
  t.after(() => app.close())
  const start = await app.request('/api/learning/start', { method: 'POST' })
  const path = '/api/learning/' + (await start.json()).id
  const response = await app.request(path + '/events', { signal: AbortSignal.timeout(5000) })
  assert.match(response.headers.get('content-type') ?? '', /text\/event-stream/)
  const stream = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  assert.match((await stream.read()).value ?? '', /"phase":"waiting"/)
  assert.equal((await app.request(path + '/stop', { method: 'POST' })).status, 200)
  assert.match((await stream.read()).value ?? '', /"phase":"cancelled"/)
  assert.equal((await stream.read()).done, true)
})

test('API, SSE, relearning, restart, and cascade deletion', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'ir-test-'))
  const path = join(directory, 'test.db')
  const provider = new Fake()
  let app = createApp(devices, provider, path, false)
  t.after(async () => {
    await app.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const learn = async () => {
    const sessionId = (await app.inject({ method: 'POST', url: '/api/learning/start' })).json().id
    const events = await app.inject('/api/learning/' + sessionId + '/events')
    assert.match(events.body, /"phase":"success"/)
    assert.ok(!events.body.includes('signal-'))
    return sessionId
  }
  const remoteId = (
    await app.inject({ method: 'POST', url: '/api/remotes', payload: { name: '电视', icon: 'tv' } })
  ).json().id
  const sessionId = await learn()
  const preview = await app.inject({ method: 'POST', url: '/api/learning/' + sessionId + '/test' })
  assert.equal(preview.statusCode, 200)
  const created = await app.inject({
    method: 'POST',
    url: '/api/buttons',
    payload: { remoteId, name: '电源', sessionId },
  })
  const button = '/api/buttons/' + created.json().id
  assert.equal(created.statusCode, 200)
  const invalid = await app.inject({ method: 'PUT', url: button, payload: { name: '更名', sessionId } })
  assert.equal(invalid.statusCode, 404)
  provider.winner = devices[2].id
  const replacement = await learn()
  await app.inject({ method: 'POST', url: button + '/send' })
  assert.deepEqual(provider.sent, ['ir_002/signal-ir_002', 'ir_002/signal-ir_002'])
  const updated = await app.inject({
    method: 'PUT',
    url: button,
    payload: { name: '新按键', sessionId: replacement },
  })
  assert.equal(updated.statusCode, 200)
  await app.close()
  app = createApp(devices, provider, path, true)
  const home = await app.inject('/api/remotes')
  assert.doesNotMatch(home.body, /test-only-secret|accessId|signal-|mock-living/)
  const remotes = home.json().remotes
  assert.equal(remotes.length, 1)
  assert.equal(remotes[0].buttons[0].name, '新按键')
  assert.equal(remotes[0].buttons[0].deviceId, 'ir_003')
  await app.inject({ method: 'POST', url: button + '/send' })
  assert.deepEqual(provider.sent.slice(2), ['ir_003/signal-ir_003'])
  await app.inject({ method: 'DELETE', url: '/api/remotes/' + remoteId })
  assert.equal((await app.inject({ method: 'POST', url: button + '/send' })).statusCode, 404)
  await app.close()
  app = createApp(devices, provider, path, true)
  assert.deepEqual((await app.inject('/api/remotes')).json().remotes, [])
})
