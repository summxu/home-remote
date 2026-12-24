import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createApp } from './http.ts'
import { openStore } from '../server/database.ts'
import { ApiError } from '../server/learning.ts'
import { nextRun, schedules } from '../server/schedules.ts'
import { infraredDevices } from '../server/config/infrared.ts'
import { MockInfrared } from '../server/providers/infrared.ts'

const monday = new Date(2030, 0, 7, 8, 15, 10)
test('weekly recurrence, day boundary and one-time expiry use server local time', () => {
  assert.equal(nextRun({ days: [1], date: null, time: '08:15' }, monday), '2030-01-14T08:15')
  assert.equal(
    nextRun({ days: [1, 2, 3, 4, 5], date: null, time: '00:00' }, new Date(2030, 0, 11, 23, 59)),
    '2030-01-14T00:00',
  )
  assert.equal(nextRun({ days: [1, 7], date: null, time: '08:16' }, monday), '2030-01-07T08:16')
  assert.equal(nextRun({ days: [], date: '2030-01-07', time: '08:15' }, monday), null)
})

function fixture() {
  const { db, addButton, addRemote } = openStore(':memory:', infraredDevices, false)
  const rid = addRemote('空调', 'ac')
  const buttonId = addButton(rid, '开机', {
    deviceId: 'ir_001',
    signal: { kind: 'mock', value: 'test' },
  })
  const rule = { enabled: true, buttonId, time: '08:15', days: [], date: '2030-01-07' }
  return { db, rid, rule }
}

test('claim one occurrence once, skip missed minutes and store failure without retry', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2030, 0, 7, 8, 10) })
  const { db, rule } = fixture()
  t.after(() => db.close())
  const sent: string[] = []
  const jobs = schedules(db, async (id) => {
    sent.push(id)
    if (sent.length === 2) throw new ApiError('设备离线')
    return { device: '客厅' }
  })
  jobs.save(rule)
  await Promise.all([jobs.runDue(monday), jobs.runDue(monday)])
  await jobs.runDue(monday)
  assert.deepEqual(sent, [rule.buttonId])
  assert.equal(jobs.list()[0].enabled, false)
  assert.equal(jobs.list()[0].lastStatus, 'success')
  const { id } = jobs.save({ ...rule, date: null, days: [1, 2, 3, 4, 5] })
  await jobs.runDue(monday)
  await jobs.runDue(monday)
  assert.equal(sent.length, 2)
  assert.equal(jobs.list()[0].lastResult, '设备离线')
  assert.equal(jobs.list()[0].nextRun, '2030-01-08T08:15')
  await jobs.runDue(new Date(2030, 0, 8, 8, 16))
  assert.equal(jobs.list()[0].lastStatus, 'missed')
  assert.equal(jobs.list()[0].nextRun, '2030-01-09T08:15')
  jobs.toggle(id, false)
  await jobs.runDue(new Date(2030, 0, 9, 8, 15))
  assert.equal(sent.length, 2)
})

test('task API validates rules, updates, pauses, deletes, and cascades from remote', async (t) => {
  const app = createApp(infraredDevices, new MockInfrared(), ':memory:')
  t.after(() => app.close())
  const remote = (await app.inject('/api/remotes')).json().remotes[0]
  const url = '/api/schedules'
  const payload = { enabled: true, buttonId: remote.buttons[0].id, time: '20:00', days: [1, 2, 4] }
  for (const wrong of [
    { time: '25:00' },
    { date: '2030-02-30' },
    { date: '2000-01-01' },
    { days: [0] },
    { days: [] },
    { buttonId: 'missing' },
  ]) {
    const res = await app.inject({ method: 'POST', url, payload: { ...payload, ...wrong } })
    assert.equal(res.statusCode, 400)
  }
  const add = async () => (await app.inject({ method: 'POST', url, payload })).json().id
  const list = async () => (await app.inject(url)).json().tasks
  const id = await add()
  assert.ok(id)
  await app.inject({ method: 'PUT', url: url + '/' + id, payload: { ...payload, time: '18:30' } })
  assert.equal((await list())[0].time, '18:30')
  await app.inject({ method: 'PATCH', url: url + '/' + id, payload: { enabled: false } })
  assert.equal((await list())[0].nextRun, null)
  await app.inject({ method: 'PATCH', url: url + '/' + id, payload: { enabled: true } })
  assert.match((await list())[0].nextRun, /T18:30$/)
  await app.inject({ method: 'DELETE', url: url + '/' + id })
  assert.deepEqual(await list(), [])
  await add()
  await app.inject({ method: 'DELETE', url: '/api/remotes/' + remote.id })
  assert.deepEqual(await list(), [])
})

test('server runs due task using latest binding without a browser, and restart cannot repeat it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2030, 0, 7, 8, 10) })
  const dir = mkdtempSync(join(tmpdir(), 'remote-schedule-'))
  const path = join(dir, 'home.db')
  const sent: string[] = []
  const provider = new MockInfrared()
  provider.send = async (d, signal) => {
    sent.push(d.id + '/' + signal.value)
  }
  let app = createApp(infraredDevices, provider, path)
  t.after(async () => {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const remote = (await app.inject('/api/remotes')).json().remotes[0]
  const buttonId = remote.buttons[0].id
  const url = '/api/schedules'
  await app.inject({
    method: 'POST',
    url,
    payload: { enabled: true, buttonId, time: '08:15', days: [1, 2, 3, 4, 5, 6, 7] },
  })
  await app.close()
  const db = new DatabaseSync(path)
  db.prepare('UPDATE buttons SET ir_device_id=?, signal=? WHERE id=?').run(
    'ir_002',
    JSON.stringify({ kind: 'mock', value: 'new-code' }),
    buttonId,
  )
  t.mock.timers.setTime(monday.getTime())
  db.close()
  for (let i = 0; i < 2; i++) {
    app = createApp(infraredDevices, provider, path)
    await app.listen()
    await app.close()
    assert.deepEqual(sent, ['ir_002/new-code'])
  }
})
