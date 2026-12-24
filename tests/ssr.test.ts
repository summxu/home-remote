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

test('home and management links render standalone pages without overlays', async (t) => {
  const devices = infraredDevices.map((device, i) => ({ ...device, offline: i !== 0 }))
  const app = createApp(devices, new MockInfrared(), ':memory:')
  t.after(() => app.close())
  const { remotes } = (await app.inject('/api/remotes')).json()
  const remote = remotes[0]
  const button = remote.buttons[0]
  const base = '/remotes/' + remote.id
  const task = await app.inject({
    url: '/api/schedules',
    method: 'POST',
    payload: { buttonId: button.id, enabled: false, time: '08:00', date: null, days: [1] },
  })
  assert.equal(task.statusCode, 200)
  const schedule = '/schedules/' + task.json().id

  async function page(path: string) {
    const result = await app.inject(path)
    assert.equal(result.statusCode, 200, path)
    const html = result.body
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
      .replace(/<!--.*?-->/g, '')
    assert.doesNotMatch(html, /<dialog\b|\bpopover=|aria-modal=/)
    assert.equal(html.match(/<main\b/g)?.length, 1, path)
    return html
  }

  const home = await page('/')
  assert.doesNotMatch(home, /<header\b|<img\b|我的遥控器|客厅红外|更多操作/)
  assert.match(home, /href="\/devices"[^>]*>红外设备.*?1 台在线/)
  assert.ok(home.includes('href="' + base + '"'))
  assert.match(home, /管理客厅电视/)
  for (const [path, title] of [
    ['/devices', '红外设备'],
    ['/remotes/new', '添加遥控器'],
    [base, '管理遥控器'],
    [base + '/delete', '删除遥控器'],
    [base + '/keys/new', '添加按键'],
    [base + '/keys/' + button.id, '编辑按键'],
    [base + '/keys/' + button.id + '/delete', '删除按键'],
    ['/schedules', '定时任务'],
    ['/schedules/new?remote=' + remote.id, '添加定时任务'],
    [schedule, '编辑定时任务'],
    [schedule + '/delete', '删除定时任务'],
    [schedule + '/reschedule', '编辑定时任务'],
  ]) {
    const html = await page(path)
    assert.ok(html.includes('<h1>' + title + '</h1>'), path)
    assert.doesNotMatch(html, /<article\b/)
  }
})
