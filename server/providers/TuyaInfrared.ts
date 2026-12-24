import type { Device, InfraredProvider, Signal } from './infrared.ts'

// Reserved for hardware integration. Never treat a simulated code as a real command.
export class TuyaInfrared implements InfraredProvider {
  async learn(_device: Device, _abort: AbortSignal): Promise<Signal> {
    throw new Error('尚未接入涂鸦云学习接口')
  }
  async send(_device: Device, _signal: Signal): Promise<void> {
    throw new Error('尚未接入涂鸦云发送接口')
  }
}
