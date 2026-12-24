import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { Device, InfraredProvider, Signal } from './providers/infrared.ts'

export class ApiError extends Error {
  statusCode: number
  constructor(message: string, code = 400) {
    super(message)
    this.statusCode = code
  }
}

type Phase = 'waiting' | 'success' | 'cancelled' | 'timeout' | 'failed'
export type Binding = { deviceId: string; signal: Signal }

export class Session {
  id = randomUUID()
  phase: Phase = 'waiting'
  deadline: number
  result?: Binding
  offline = new Set<string>()
  events = new EventEmitter()
  controller = new AbortController()
  timer: NodeJS.Timeout
  constructor(timeout: number) {
    this.deadline = Date.now() + timeout
    this.timer = setTimeout(() => this.finish('timeout'), timeout)
  }
  snapshot() {
    return {
      id: this.id,
      phase: this.phase,
      remaining: Math.max(0, this.deadline - Date.now()),
      offline: [...this.offline],
      winner: this.result?.deviceId,
    }
  }
  finish(phase: Phase, binding?: Binding) {
    // One synchronous transition, including when multiple promises resolve in the same tick.
    if (this.phase !== 'waiting') return
    this.phase = phase
    this.result = binding
    clearTimeout(this.timer)
    this.controller.abort()
    this.events.emit('change')
  }
}

export class LearningService {
  sessions = new Map<string, Session>()
  active?: Session
  devices: Device[]
  provider: InfraredProvider
  timeout: number

  constructor(devices: Device[], provider: InfraredProvider, timeout = 30000) {
    this.devices = devices
    this.provider = provider
    this.timeout = timeout
  }
  start() {
    if (!this.devices.length) throw new ApiError('请先配置红外设备', 409)
    if (this.active) throw new ApiError('已有学习任务进行中，请稍后重试', 409)
    const session = new Session(this.timeout)
    this.sessions.set(session.id, session)
    this.active = session
    const listeners = this.devices.map(async (device) => {
      try {
        const signal = await this.provider.learn(device, session.controller.signal)
        if (!signal.value?.trim()) throw new Error('invalid code')
        if (Date.now() >= session.deadline) session.finish('timeout')
        else session.finish('success', { deviceId: device.id, signal })
      } catch {
        if (session.phase !== 'waiting') return
        session.offline.add(device.id)
        if (session.offline.size === this.devices.length) session.finish('failed')
        else session.events.emit('change')
      }
    })
    // Hold the lock until even the losing devices have left learning mode.
    void Promise.allSettled(listeners).then(() => {
      this.active = undefined
      setTimeout(() => this.sessions.delete(session.id), 600000).unref()
    })
    return session.snapshot()
  }
  get(id: string) {
    const session = this.sessions.get(id)
    if (!session) throw new ApiError('学习任务已过期，请重新学习', 404)
    return session
  }
  result(id: string) {
    const result = this.get(id).result
    if (!result) throw new ApiError('尚未收到有效信号')
    return result
  }
  async send(binding: Binding) {
    const device = this.devices.find((d) => d.id === binding.deviceId)
    if (!device) throw new ApiError('绑定的红外设备已移除，请重新学习', 409)
    if (this.active) throw new ApiError('正在学习，请稍后再发送', 409)
    try {
      await this.provider.send(device, binding.signal)
      return { device: device.name }
    } catch {
      throw new ApiError(device.name + ' 发送失败，请检查设备连接', 503)
    }
  }
}
