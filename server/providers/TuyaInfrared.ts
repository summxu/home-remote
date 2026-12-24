import { spawn } from 'node:child_process'
import { isIPv4 } from 'node:net'
import { fileURLToPath } from 'node:url'
import type { Device, InfraredProvider, Signal } from './infrared.ts'

const script = fileURLToPath(new URL('./tuya_ir.py', import.meta.url))

function settings(device: Device) {
  const { deviceId, ip, localKey, version, controlType } = device
  if (!deviceId?.trim() || !ip || !isIPv4(ip) || !localKey || Buffer.byteLength(localKey) !== 16 ||
      !version || ![3.3, 3.4, 3.5].includes(version) ||
      (controlType !== undefined && controlType !== 1 && controlType !== 2))
    throw new Error(device.name + ' 的 Tuya 配置无效，请检查 deviceId、ip、localKey、version 和 controlType')
  return { deviceId, ip, localKey, version, controlType }
}

export function checkPython() {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(process.env.TUYA_PYTHON || 'python', [script, '--check'], {
      windowsHide: true, stdio: 'inherit', timeout: 30000,
    })
    child.on('error', reject)
    child.on('close', status => {
      if (status === 0) resolve()
      else reject(new Error('Python 桥接检查失败，请确认已安装 requirements.txt 中的依赖'))
    })
  })
}

export class TuyaInfrared implements InfraredProvider {
  private busy = new Set<string>()

  constructor(devices: Device[]) {
    const ids = devices.map(device => settings(device).deviceId)
    if (new Set(ids).size !== ids.length) throw new Error('Tuya deviceId 重复')
  }

  private async run(device: Device, action: 'send' | 'learn', code?: string, abort?: AbortSignal) {
    abort?.throwIfAborted()
    if (this.busy.has(device.id)) throw new Error('设备不可用')
    const request = JSON.stringify({ ...settings(device), action, code })
    this.busy.add(device.id)
    try {
      return await new Promise<unknown>((resolve, reject) => {
        const child = spawn(process.env.TUYA_PYTHON || 'python', [script], {
          windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
        })
        let output = ''
        let timer = setTimeout(() => child.kill(), abort ? 35000 : 8500)
        const cancel = () => {
          child.stdin.end()
          clearTimeout(timer)
          timer = setTimeout(() => child.kill(), 4000)
        }
        abort?.addEventListener('abort', cancel, { once: true })
        child.stdout.on('data', chunk => { output += chunk })
        child.stdin.on('error', () => child.kill())
        child.on('error', reject)
        child.on('close', status => {
          clearTimeout(timer)
          abort?.removeEventListener('abort', cancel)
          if (abort?.aborted) return reject(abort.reason)
          if (status !== 0) return reject(new Error('TinyTuya 执行失败'))
          try {
            resolve(JSON.parse(output))
          } catch {
            reject(new Error('TinyTuya 返回无效结果'))
          }
        })
        child.stdin.write(request + '\n')
        if (!abort) child.stdin.end()
      })
    } finally {
      this.busy.delete(device.id)
    }
  }

  async learn(device: Device, abort: AbortSignal): Promise<Signal> {
    const value = await this.run(device, 'learn', undefined, abort)
    if (typeof value !== 'string' || !value) throw new Error('无效红外码')
    return { kind: 'raw', value }
  }

  async send(device: Device, signal: Signal) {
    if (signal.kind !== 'raw' || !signal.value) throw new Error('请重新学习真机按键')
    if (await this.run(device, 'send', signal.value) !== true) throw new Error('发送失败')
  }
}
