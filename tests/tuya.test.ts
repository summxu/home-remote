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
    assert.deepEqual(app.home(), { devices: [], remotes: [] })
    assert.throws(() => app.learning.start(), /请先配置/)
    assert.equal(app.learning.active, undefined)
  } finally {
    await app.close()
  }
})
