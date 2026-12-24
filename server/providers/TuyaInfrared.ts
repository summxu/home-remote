import { isIPv4 } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'
import TuyAPI from 'tuyapi'
import type { Device, InfraredProvider, Signal } from './infrared.ts'

type Layout = 1 | 2
type Client = Pick<TuyAPI, 'connect' | 'disconnect' | 'isConnected' | 'get' | 'set' | 'on' | 'off'>

function createClient(device: Device): Client {
  return new TuyAPI({
    id: device.deviceId,
    key: device.localKey,
    ip: device.ip,
    version: device.version,
    issueGetOnConnect: false,
  })
}

function validate(device: Device) {
  const { deviceId, ip, localKey, version, controlType } = device
  if (!deviceId?.trim() || !isIPv4(ip) || localKey?.length !== 16 || Buffer.byteLength(localKey) !== 16 ||
      ![3.3, 3.4, 3.5].includes(version) ||
      (controlType !== undefined && controlType !== 1 && controlType !== 2))
    throw new Error(device.name + ' 的 Tuya 配置无效，请检查 deviceId、ip、localKey、version 和 controlType')
  return deviceId
}

function validCode(code: unknown): code is string {
  return typeof code === 'string' && code.length > 0 && Buffer.from(code, 'base64').toString('base64') === code
}

function study(client: Client, type: Layout, control: 'study' | 'study_exit') {
  // Some receivers only report a learned code, with no acknowledgement for study commands.
  const data: Record<string, string> = type === 1 ? { 201: JSON.stringify({ control }) } : { 1: control }
  return client.set({ multiple: true, data, shouldWaitForResponse: false })
}

export class TuyaInfrared implements InfraredProvider {
  private busy = new Set<string>()
  private layouts = new Map<string, Layout>()
  private createClient: typeof createClient

  constructor(devices: Device[], factory = createClient) {
    const ids = devices.map(validate)
    if (new Set(ids).size !== ids.length) throw new Error('Tuya deviceId 重复')
    this.createClient = factory
  }

  private async detect(client: Client, device: Device, stopped: Promise<never>): Promise<Layout> {
    const known = device.controlType ?? this.layouts.get(device.deviceId)
    if (known) return known
    // Some receivers do not publish their schema after power-up until a command arrives.
    await Promise.race([study(client, 1, 'study_exit'), stopped])
    await Promise.race([study(client, 2, 'study_exit'), stopped])
    const status = await Promise.race([client.get({ schema: true }), stopped])
    const dps = typeof status === 'object' && status?.dps
    if (dps && ('201' in dps || '1' in dps)) {
      const layout = '201' in dps ? 1 : 2
      this.layouts.set(device.deviceId, layout)
      return layout
    }
    throw new Error('无法识别红外设备，请配置 controlType')
  }

  private async run<T>(
    device: Device,
    signal: AbortSignal,
    operation: (client: Client, layout: Layout, stopped: Promise<never>) => Promise<T>,
  ) {
    signal.throwIfAborted()
    if (this.busy.has(device.id)) throw new Error('设备不可用')
    const client = this.createClient(device)
    this.busy.add(device.id)
    const stopped = Promise.withResolvers<never>()
    const cancel = () => stopped.reject(signal.reason)
    const failed = () => stopped.reject(new Error('红外设备连接失败'))
    signal.addEventListener('abort', cancel, { once: true })
    client.on('error', failed)
    client.on('disconnected', failed)
    try {
      await Promise.race([client.connect(), stopped.promise])
      const layout = await this.detect(client, device, stopped.promise)
      signal.throwIfAborted()
      return await operation(client, layout, stopped.promise)
    } finally {
      signal.removeEventListener('abort', cancel)
      client.off('disconnected', failed)
      client.disconnect()
      this.busy.delete(device.id)
    }
  }

  async learn(device: Device, abort: AbortSignal): Promise<Signal> {
    return this.run<Signal>(device, abort, async (client, layout, stopped) => {
      const report = Promise.withResolvers<string>()
      const receive = (packet: { dps?: Record<string, unknown> }) => {
        const value = packet?.dps?.[layout === 1 ? '202' : '2']
        if (validCode(value)) report.resolve(value)
      }
      await Promise.race([study(client, layout, 'study_exit'), stopped])
      abort.throwIfAborted()
      client.on('data', receive)
      client.on('dp-refresh', receive)
      try {
        await Promise.race([study(client, layout, 'study'), stopped])
        return { kind: 'raw', value: await Promise.race([report.promise, stopped]) }
      } finally {
        client.off('data', receive)
        client.off('dp-refresh', receive)
        if (client.isConnected()) {
          await study(client, layout, 'study_exit')
          // Non-waiting set() queues the write. Let it reach the socket before disconnect.
          await wait(50)
        }
      }
    })
  }

  async send(device: Device, signal: Signal) {
    if (signal.kind !== 'raw' || !validCode(signal.value)) throw new Error('请重新学习真机按键')
    await this.run(device, AbortSignal.timeout(8500), async (client, layout, stopped) => {
      const data: Record<string, string | number> = layout === 1
        ? { 201: JSON.stringify({ control: 'send_ir', type: 0, head: '', key1: '1' + signal.value }) }
        : { 1: 'study_key', 7: signal.value, 13: 0 }
      await Promise.race([client.set({ multiple: true, data, shouldWaitForResponse: true }), stopped])
    })
  }
}
