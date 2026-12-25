import { isIPv4 } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'
import { MiioDevice } from '@martyndevries/xiaomi-miio'
import { ApiError } from '../learning.ts'
import { canSchedule, type VacuumAction } from '../../shared/vacuum.ts'

export type VacuumConfig = { model: 'ijai.vacuum.v14'; name: string; ip: string; token: string }
type Client = Pick<MiioDevice, 'connect' | 'call' | 'destroy'>

const stepMs = 450
function createClient(config: VacuumConfig, timeout: number): Client {
  return new MiioDevice({
    address: config.ip,
    token: Buffer.from(config.token, 'hex'),
    timeout,
    retries: 0,
  })
}

// urn:miot-spec-v2:device:vacuum:0000A006:ijai-v14:2
const actions = { start: [2, 1], pause: [2, 2], dock: [3, 1] } as const
const levels = { quiet: 0, standard: 1, medium: 2, turbo: 3 }
const directions = { forward: 1, left: 2, right: 3, back: 4, stop: 5, exit: 10 }

function checked(response: unknown) {
  const item = Array.isArray(response) ? response[0] : response
  if (item?.code !== 0) {
    const code = Number.isInteger(item?.code) ? '（' + item.code + '）' : ''
    throw new ApiError('机器人未确认指令' + code, 502)
  }
  return item
}

async function write(client: Client, piid: number, value: number) {
  checked(await client.call('set_properties', [{ did: '7-' + piid, siid: 7, piid, value }]))
}

export class MiotVacuum {
  readonly name: string
  private client: (timeout: number) => Client
  private busy = false
  private stopMotion?: { abort: () => void; completion: Promise<void> }

  constructor(config: VacuumConfig, factory = createClient) {
    if (config.model !== 'ijai.vacuum.v14' || !config.name?.trim() || !isIPv4(config.ip) ||
        typeof config.token !== 'string' || !/^[\da-f]{32}$/i.test(config.token))
      throw new Error('扫地机器人配置无效，请检查型号、名称、IPv4 和 32 位十六进制 Token')
    this.name = config.name.trim()
    this.client = (timeout) => factory(config, timeout)
  }

  private async run<T>(operation: (client: Client) => Promise<T>, timeout = 1500) {
    let client: Client | undefined
    try {
      client = this.client(timeout)
      await client.connect()
      return await operation(client)
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError('连接失败，请核对 IP 和 Token', 502)
    } finally {
      client?.destroy()
    }
  }

  async readSuction(): Promise<number> {
    return this.run(async (client) => {
      const reply = await client.call('get_properties', [{ did: '7-5', siid: 7, piid: 5 }])
      const { value } = checked(reply)
      if (!Object.values(levels).includes(value)) throw new ApiError('无法读取吸力', 502)
      return value
    })
  }

  async execute(action: VacuumAction): Promise<void> {
    if (action === 'stop' && this.stopMotion) {
      this.stopMotion.abort()
      return this.stopMotion.completion
    }
    if (this.busy) throw new ApiError('机器人正忙，请稍后重试', 409)
    this.busy = true
    try {
      if (action === 'stop') {
        await this.run((client) => this.stopAndExit(client))
      } else if (action === 'start' || action === 'pause' || action === 'dock') {
        // Xiaomi Miot falls back to stop-sweeping when pause is absent.
        const [siid, aiid] = actions[action]
        const params = { did: siid + '-' + aiid, siid, aiid, in: [] }
        await this.run(async (client) => {
          // miIO forwards params unchanged. MIoT action takes an object despite the array-only typing.
          checked(await client.call('action', params as unknown as unknown[]))
        })
      } else if (canSchedule(action)) {
        await this.run((client) => write(client, 5, levels[action]))
      } else {
        const stop = new AbortController()
        const completion = this.move(directions[action], stop.signal)
        this.stopMotion = { abort: () => stop.abort(), completion }
        await completion
      }
    } finally {
      this.stopMotion = undefined
      this.busy = false
    }
  }

  private move(direction: number, signal: AbortSignal) {
    // The transport serializes requests. Bound the first acknowledgement wait to one step.
    return this.run(async (client) => {
      try {
        if (signal.aborted) return
        const deadline = wait(stepMs, undefined, { signal }).catch(() => {})
        await write(client, 16, direction)
        await deadline
      } finally {
        await this.stopAndExit(client)
      }
    }, stepMs)
  }

  private async stopAndExit(client: Client) {
    try {
      try {
        await write(client, 16, directions.stop)
      } finally {
        await write(client, 16, directions.exit)
      }
    } catch {
      throw new ApiError('停止或退出未确认，请检查机器人', 502)
    }
  }
}
