import TuyAPI from 'tuyapi'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApp } from '../server/app.ts'
import { TuyaInfrared } from '../server/providers/TuyaInfrared.ts'
import { infraredDevices } from './fixtures.ts'

const device = {
  ...infraredDevices[0], deviceId: 'private-device', ip: '127.0.0.1', localKey: '0123456789abcdef',
}

test('Tuya rejects empty settings and duplicate hardware', () => {
  assert.throws(() => new TuyaInfrared([{ ...device, ip: '' }]), /配置无效/)
  assert.throws(() => new TuyaInfrared([device, { ...device, id: 'second' }]), /重复/)
})

test('Tuya exposes only public fields and rejects mock codes and cancelled learns', async () => {
  const provider = new TuyaInfrared([device])
  const app = createApp([device], provider, ':memory:')
  try {
    assert.deepEqual(app.home(), {
      remotes: [], devices: [{ id: device.id, name: device.name }],
      vacuum: { configured: false, name: '米家扫地机器人' },
    })
    await assert.rejects(provider.send(device, JSON.parse('{"kind":"mock","value":"demo"}')), /重新学习/)
    await assert.rejects(provider.learn(device, AbortSignal.abort()), { name: 'AbortError' })
  } finally {
    await app.close()
  }
})

test('unconfigured service starts empty and cannot begin learning', async () => {
  const app = createApp([], new TuyaInfrared([]), ':memory:')
  try {
    assert.deepEqual(app.home(), {
      devices: [], remotes: [], vacuum: { configured: false, name: '米家扫地机器人' },
    })
    assert.throws(() => app.learning.start(), /请先配置/)
    assert.equal(app.learning.active, undefined)
  } finally {
    await app.close()
  }
})

function receiver() {
  const client = new TuyAPI({ id: device.deviceId, ip: device.ip, key: device.localKey })
  const writes: Parameters<TuyAPI['set']>[0][] = []
  let connected = false
  client.connect = async () => (connected = true)
  client.disconnect = () => { connected = false }
  client.isConnected = () => connected
  client.set = async options => {
    writes.push(options)
    return { dps: {} }
  }
  return { client, writes, provider: new TuyaInfrared([device], () => client) }
}

for (const controlType of [1, 2] as const) {
  test('learn and replay a saved Base64 code with control type ' + controlType, async () => {
    const { client, writes, provider } = receiver()
    const configured = { ...device, controlType }
    const command = (control: string) => controlType === 1
      ? { 201: JSON.stringify({ control }) } : { 1: control }
    const code = 'AQACAA=='
    const learning = provider.learn(configured, new AbortController().signal)
    await new Promise(resolve => setImmediate(resolve))
    await assert.rejects(provider.send(configured, { kind: 'raw', value: code }), /不可用/)
    const dp = controlType === 1 ? '202' : '2'
    const event = controlType === 1 ? 'dp-refresh' : 'data'
    client.emit(event, { dps: { [dp]: 'invalid!' } })
    client.emit(event, { dps: { [dp]: code } })
    const signal = await learning
    assert.deepEqual(signal, { kind: 'raw', value: code })
    assert.equal(client.isConnected(), false)
    assert.equal(client.listenerCount(event), 0)
    assert.deepEqual(writes, ['study_exit', 'study', 'study_exit'].map(control => ({
      multiple: true, data: command(control), shouldWaitForResponse: false,
    })))
    await provider.send(configured, JSON.parse(JSON.stringify(signal)))
    assert.deepEqual(writes[3], {
      multiple: true, shouldWaitForResponse: true,
      data: controlType === 1
        ? { 201: JSON.stringify({ control: 'send_ir', type: 0, head: '', key1: '1' + code }) }
        : { 1: 'study_key', 7: code, 13: 0 },
    })
    assert.equal(client.isConnected(), false)
  })
}

test('auto detection ignores old reports and cancellation exits learning', async () => {
  const { client, writes, provider } = receiver()
  client.get = async () => {
    const status = { dps: { 1: 'study_exit', 2: 'AQACAA==' } }
    client.emit('data', status)
    return status
  }
  const controller = new AbortController()
  const task = provider.learn(device, controller.signal)
  await new Promise(resolve => setImmediate(resolve))
  controller.abort()
  await assert.rejects(task, { name: 'AbortError' })
  assert.deepEqual(writes.at(-1), { multiple: true, data: { 1: 'study_exit' }, shouldWaitForResponse: false })
  assert.equal(client.isConnected(), false)
})

test('transport errors reject a pending send without repeating it', async () => {
  const { client, provider } = receiver()
  let calls = 0
  client.set = async () => {
    calls++
    client.emit('error', new Error('offline'))
    return new Promise(() => {})
  }
  await assert.rejects(provider.send({ ...device, controlType: 1 }, { kind: 'raw', value: 'AQACAA==' }), /连接失败/)
  assert.equal(calls, 1)
  assert.equal(client.isConnected(), false)
})
