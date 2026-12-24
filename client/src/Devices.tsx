import { useOutletContext } from 'react-router'
import { RadioTower } from 'lucide-react'
import type { Home } from './api'
import { Page } from './ui'

export const meta = () => [{ title: '红外设备 · 智家遥控' }]

export default function Devices() {
  const { devices } = useOutletContext<Home>()
  return (
    <Page title="红外设备">
      <p className="subtitle">共 {devices.length} 台 · Tuya 局域网</p>
      {!devices.length && <p>请在服务端配置红外设备并重启服务。</p>}
      {devices.map((device) => (
        <div className="receiver" key={device.id}>
          <RadioTower size={19} />
          {device.name}
          <span className="online">已配置</span>
        </div>
      ))}
    </Page>
  )
}
