import { setTimeout as wait } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'

import type { Device, InfraredProvider, Signal } from '../server/providers/infrared.ts'

export const infraredDevices = ['客厅红外', '卧室红外', '书房红外'].map((name, i) => ({
  id: 'ir_00' + (i + 1), name, deviceId: 'test-receiver-' + i,
  ip: '127.0.0.1', version: 3.3, localKey: 'private-test-key',
}))

export class MockInfrared implements InfraredProvider {
  delay: () => number
  constructor(delay = () => 2000 + Math.random() * 3000) {
    this.delay = delay
  }
  async learn(device: Device & { offline?: boolean }, abort: AbortSignal): Promise<Signal> {
    if (device.offline) throw new Error('offline')
    await wait(this.delay(), undefined, { signal: abort })
    return { kind: 'raw', value: randomUUID() }
  }
  async send(device: Device & { offline?: boolean }, signal: Signal) {
    if (device.offline || signal.kind !== 'raw') throw new Error('unavailable')
    await wait(120)
  }
}
