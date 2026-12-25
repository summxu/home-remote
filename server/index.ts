import { existsSync, mkdirSync } from 'node:fs'
import { serve } from './ssr.ts'
import { createApp } from './app.ts'
import { TuyaInfrared } from './providers/TuyaInfrared.ts'
import type { Device } from './providers/infrared.ts'
import { MiotVacuum, type VacuumConfig } from './providers/MiotVacuum.ts'

const local = new URL('./config/tuya.local.ts', import.meta.url)
const devices: Device[] = existsSync(local) ? (await import(local.href)).infraredDevices : []
if (!devices.length) console.warn('尚未配置红外设备，请填写 server/config/tuya.local.ts 后重启')

const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || (dev ? 3001 : 3000))
mkdirSync('data', { recursive: true })
const xiaomiLocal = new URL('./config/xiaomi.local.ts', import.meta.url)
const vacuumConfig: VacuumConfig | undefined = existsSync(xiaomiLocal) ? (await import(xiaomiLocal.href)).vacuum : undefined
let vacuum: MiotVacuum | undefined
if (vacuumConfig?.ip || vacuumConfig?.token) {
  try {
    vacuum = new MiotVacuum(vacuumConfig)
  } catch {
    console.warn('机器人配置无效，请检查 xiaomi.local.ts 中的型号、名称、IP 和 Token')
  }
}
const app = createApp(devices, new TuyaInfrared(devices), process.env.DB_PATH || 'data/tuya.db', 30000, vacuum)

const host = dev ? '127.0.0.1' : process.env.HOST || '0.0.0.0'
const server = await serve(app, { host, port, dev })
console.log('智家遥控 http://' + (host === '0.0.0.0' ? 'localhost' : host) + ':' + server.port)
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void server.close())
}
