import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApp } from './http.ts'
import { infraredDevices } from '../server/config/infrared.ts'
import { MockInfrared } from '../server/providers/infrared.ts'

test('React Router serves fresh HTML and route data without exposing private device settings', async (t) => {
  const devices = infraredDevices.map((d) => ({ ...d, accessSecret: 'private-test-key' }))
  const app = createApp(devices, new MockInfrared(), ':memory:')
  t.after(() => app.close())
  const first = await app.inject('/')
  assert.equal(first.statusCode, 200, first.body.slice(0, 250))
  assert.match(first.headers['content-type'] ?? '', /text\/html/)
  const markup = first.body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
  assert.match(markup, /<article [^>]*>[\s\S]*客厅电视/)
  assert.match(markup, /<button [^>]*>[\s\S]*音量\+/)
  assert.doesNotMatch(first.body, /private-test-key|accessSecret|mock-living|客厅电视\/电源/)
  const css = first.body.match(/href="(\/assets\/[^"]+\.css)"/)
  assert.ok(css)
  assert.equal((await app.inject(css[1])).statusCode, 200)
  const created = await app.inject({
    method: 'POST',
    url: '/api/remotes',
    payload: { name: 'SSR <新设备>', icon: 'tv' },
  })
  assert.equal(created.statusCode, 200)
  const refreshed = await app.inject('/')
  assert.match(refreshed.body, /SSR &lt;新设备&gt;/)
  const schedules = await app.inject('/schedules')
  assert.equal(schedules.statusCode, 200)
  assert.match(schedules.body, /暂无定时任务/)
  const data = await app.inject('/schedules.data')
  assert.equal(data.statusCode, 200)
  assert.match(data.body, /timeZone/)
  assert.equal((await app.inject('/api/not-found')).statusCode, 404)
})
