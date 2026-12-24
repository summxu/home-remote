import { setTimeout as wait } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'

export interface Device {
  id: string
  name: string
  deviceId: string
  accessId: string
  accessSecret: string
  region: string
  offline?: boolean
}

export type Signal = { kind: 'mock' | 'raw' | 'reference'; value: string }

export interface InfraredProvider {
  // Resolve only for a valid capture. On abort, exit learning mode before settling.
  learn(device: Device, abort: AbortSignal): Promise<Signal>
  send(device: Device, signal: Signal): Promise<void>
}

export class MockInfrared implements InfraredProvider {
  delay: () => number
  constructor(delay = () => 2000 + Math.random() * 3000) {
    this.delay = delay
  }
  async learn(device: Device, abort: AbortSignal): Promise<Signal> {
    if (device.offline) throw new Error('offline')
    await wait(this.delay(), undefined, { signal: abort })
    return { kind: 'mock', value: randomUUID() }
  }
  async send(device: Device, signal: Signal) {
    if (device.offline || signal.kind !== 'mock') throw new Error('unavailable')
    await wait(120)
    console.info('[mock send]', device.id, signal.value)
  }
}
