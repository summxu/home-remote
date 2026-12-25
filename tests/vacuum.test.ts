import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MiotVacuum, type VacuumConfig } from '../server/providers/MiotVacuum.ts'
import { openStore } from '../server/database.ts'
import { schedules } from '../server/schedules.ts'
import { createFixtureApp, createApp } from './http.ts'
import { infraredDevices, MockInfrared } from './fixtures.ts'

const config: VacuumConfig = {
  model: 'ijai.vacuum.v14', name: '客厅机器人', ip: '192.0.2.42', token: '0a'.repeat(16),
}
function fixture(reply: (index: number) => unknown = () => ({ code: 0 })) {
  const calls: unknown[] = []
  let closed = 0
  const vacuum = new MiotVacuum(config, () => ({
    connect: async () => ({ address: config.ip, deviceId: 1 }),
    async call(method, params) {
      calls.push([method, params])
      return reply(calls.length)
    },
    destroy() { closed++ },
  }))
  return { vacuum, calls, closed: () => closed }
}
const write = (piid: number, value: number) => [
  'set_properties', [{ did: '7-' + piid, siid: 7, piid, value }],
]

test('v14 sends MIoT objects for actions and arrays for the four suction levels', async () => {
  for (const token of ['', '1234', 'g'.repeat(32)])
    assert.throws(() => new MiotVacuum({ ...config, token }), /配置无效/)
  const { vacuum, calls, closed } = fixture()
  for (const action of ['start', 'pause', 'dock', 'quiet', 'standard', 'medium', 'turbo'] as const)
    await vacuum.execute(action)
  assert.deepEqual(calls, [
    ['action', { did: '2-1', siid: 2, aiid: 1, in: [] }],
    ['action', { did: '2-2', siid: 2, aiid: 2, in: [] }],
    ['action', { did: '3-1', siid: 3, aiid: 1, in: [] }],
    ...[0, 1, 2, 3].map((v) => write(5, v)),
  ])
  assert.equal(closed(), 7)
})

test('movement always stops and exits, including on errors and explicit stop', async () => {
  const { vacuum, calls } = fixture()
  const moving = vacuum.execute('forward')
  await assert.rejects(vacuum.execute('start'), /正忙/)
  await Promise.all([moving, vacuum.execute('stop')])
  assert.deepEqual(calls, [write(16, 1), write(16, 5), write(16, 10)])
  await vacuum.execute('back')
  assert.deepEqual(calls.slice(3), [write(16, 4), write(16, 5), write(16, 10)])
  const failed = fixture((index) => [{ code: index === 1 ? -42 : 0 }])
  await assert.rejects(failed.vacuum.execute('left'), /-42/)
  assert.deepEqual(failed.calls, [write(16, 2), write(16, 5), write(16, 10)])
  const rejected = fixture((index) => [{ code: index === 2 ? -1 : 0 }])
  const turn = rejected.vacuum.execute('right')
  await Promise.resolve()
  await Promise.all([
    assert.rejects(turn, /停止或退出未确认/),
    assert.rejects(rejected.vacuum.execute('stop'), /停止或退出未确认/),
  ])
  assert.deepEqual(rejected.calls, [write(16, 3), write(16, 5), write(16, 10)])
})

test('first card, API allowlist, private credentials and schedule UI', async (t) => {
  const { vacuum, calls } = fixture((index) => {
    if (index === 1) return [{ code: 0, value: 2 }]
    if (index === 2) return { code: 0 }
    throw new Error(config.token)
  })
  const app = createFixtureApp(infraredDevices, new MockInfrared(), ':memory:', 30000, vacuum)
  t.after(() => app.close())
  const home = (await app.inject('/')).body
  assert.match(home, /<article class="card vacuum"[\s\S]*客厅机器人[\s\S]*客厅电视/)
  assert.ok(!home.includes(config.token) && !home.includes(config.ip))
  const info = (await app.inject('/api/remotes')).json()
  assert.deepEqual(info.vacuum, { configured: true, name: config.name })
  const send = (action: string) =>
    app.inject({ url: '/api/vacuum/execute', method: 'POST', payload: { action } })
  assert.equal((await send('constructor')).statusCode, 400)
  assert.deepEqual((await app.inject('/api/vacuum/suction')).json(), { level: 2 })
  assert.equal((await send('standard')).statusCode, 200)
  const failure = await send('start')
  assert.equal(failure.statusCode, 502)
  assert.ok(!failure.body.includes(config.token))
  assert.equal(calls.length, 3)
  const form = (await app.inject('/schedules/new?remote=vacuum')).body
  assert.match(form, /开始清扫[\s\S]*暂停清扫[\s\S]*返回充电座[\s\S]*强力吸力/)
  assert.doesNotMatch(form, /停止移动|前进/)
  const payload = { time: '09:00', days: [1], enabled: false, vacuumAction: 'turbo' }
  const save = (params: object) => app.inject({ method: 'POST', url: '/api/schedules', payload: params })
  for (const vacuumAction of ['forward', 'stop', 'exit', 'toString'])
    assert.equal((await save({ ...payload, vacuumAction })).statusCode, 400)
  assert.equal((await save({ ...payload, buttonId: info.remotes[0].buttons[0].id })).statusCode, 400)
  const id = (await save(payload)).json().id
  assert.ok(id)
  for (const url of ['/schedules', '/schedules/' + id, '/schedules/' + id + '/delete'])
    assert.match((await app.inject(url)).body, /强力吸力/)
})

test('missing Xiaomi config keeps the first card and refuses commands', async (t) => {
  const app = createApp([], new MockInfrared(), ':memory:')
  t.after(() => app.close())
  assert.match((await app.inject('/')).body, /待配置/)
  const res = await app.inject({ method: 'POST', url: '/api/vacuum/execute', payload: { action: 'start' } })
  assert.equal(res.statusCode, 503)
  assert.throws(() => app.service.tasks.save({
    vacuumAction: 'dock', enabled: true, time: '09:15', days: [1],
  }), /尚未配置/)
})

test('migration retains infrared history and cascade, vacuum tasks claim once and record errors', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2030, 0, 7, 8, 0) })
  const { db, addRemote, addButton } = openStore(':memory:')
  t.after(() => db.close())
  const remote = addRemote('电视', 'tv')
  const key = addButton(remote, '电源', { deviceId: 'ir', signal: { kind: 'raw', value: 'x' } })
  db.exec(`CREATE TABLE schedules (
    id TEXT PRIMARY KEY, button_id TEXT NOT NULL REFERENCES buttons(id) ON DELETE CASCADE,
    time TEXT NOT NULL, date TEXT, days TEXT NOT NULL, next_run TEXT,
    last_run TEXT, last_result TEXT, last_status TEXT);
    CREATE INDEX schedules_due ON schedules(next_run);`)
  db.prepare(`INSERT INTO schedules VALUES ('old',?,'09:00',NULL,'[1]','2030-01-07T09:00',
      '2029-12-31T09:00','已发送','success')`).run(key)
  const { vacuum, calls } = fixture((index) => ({ code: index === 1 ? 0 : -2 }))
  const send = async () => { throw new Error('unexpected IR send') }
  const jobs = schedules(db, send, vacuum)
  assert.equal(jobs.list()[0].lastResult, '已发送')
  assert.equal(jobs.list()[0].nextRun, '2030-01-07T09:00')
  const rule = { time: '08:15', days: [1, 2], enabled: true, vacuumAction: 'start' }
  const { id } = jobs.save(rule)
  db.prepare('DELETE FROM remotes WHERE id=?').run(remote)
  assert.equal(jobs.list().length, 1)
  const now = new Date(2030, 0, 7, 8, 15)
  await Promise.all([jobs.runDue(now), jobs.runDue(now)])
  const restarted = schedules(db, send, vacuum)
  await restarted.runDue(now)
  assert.equal(calls.length, 1)
  assert.equal(restarted.list()[0].lastStatus, 'success')
  assert.equal(restarted.list()[0].nextRun, '2030-01-08T08:15')
  t.mock.timers.setTime(now.getTime())
  restarted.save({ ...rule, vacuumAction: 'dock' }, id)
  assert.equal(restarted.list()[0].lastStatus, null)
  await restarted.runDue(new Date(2030, 0, 8, 8, 15))
  assert.equal(restarted.list()[0].lastStatus, 'failed')
  assert.equal(calls.length, 2)
})
