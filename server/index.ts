import { existsSync, mkdirSync } from 'node:fs'
import { serve } from './ssr.ts'
import { createApp } from './app.ts'
import { checkPython, TuyaInfrared } from './providers/TuyaInfrared.ts'
import type { Device } from './providers/infrared.ts'

const local = new URL('./config/tuya.local.ts', import.meta.url)
const devices: Device[] = existsSync(local) ? (await import(local.href)).infraredDevices : []
if (!devices.length) console.warn('尚未配置红外设备，请填写 server/config/tuya.local.ts 后重启')
await checkPython()
const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || (dev ? 3001 : 3000))
mkdirSync('data', { recursive: true })
const app = createApp(devices, new TuyaInfrared(devices), process.env.DB_PATH || 'data/tuya.db')

const host = dev ? '127.0.0.1' : process.env.HOST || '0.0.0.0'
const server = await serve(app, { host, port, dev })
console.log('Tuya 局域网 http://' + (host === '0.0.0.0' ? 'localhost' : host) + ':' + server.port)
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void server.close())
}
