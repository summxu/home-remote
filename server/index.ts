import { existsSync, mkdirSync } from 'node:fs'
import { serve } from './ssr.ts'
import { createApp } from './app.ts'
import { MockInfrared } from './providers/infrared.ts'
import type { Device } from './providers/infrared.ts'

const local = new URL('./config/infrared.local.ts', import.meta.url)
const { infraredDevices }: { infraredDevices: Device[] } = existsSync(local)
  ? await import(local.href)
  : await import('./config/infrared.ts')
const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || (dev ? 3001 : 3000))
const scenario = process.env.MOCK_SCENARIO
const devices = infraredDevices.map((d, i) => ({
  ...d,
  offline: d.offline || (scenario === 'offline' && i === 0),
}))
const provider = new MockInfrared(
  scenario === 'timeout' ? () => 60000 : scenario === 'race' ? () => 2000 : undefined,
)
mkdirSync('data', { recursive: true })
const app = createApp(
  devices,
  provider,
  process.env.DB_PATH || 'data/device.db',
  process.env.DEMO !== '0',
)

const host = dev ? '127.0.0.1' : process.env.HOST || '0.0.0.0'
const server = await serve(app, { host, port, dev })
console.log('模拟模式 http://' + (host === '0.0.0.0' ? 'localhost' : host) + ':' + server.port)
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void server.close())
}
