import { useOutletContext } from 'react-router'
import { RadioTower } from 'lucide-react'
import type { Home } from './api'
import { Page } from './ui'

export const meta = () => [{ title: '红外设备 · 智家遥控' }]

export default function Devices() {
  const { devices } = useOutletContext<Home>()
  return (
    <Page title="红外设备">
      <p className="subtitle">共 {devices.length} 台 · 模拟模式</p>
      {devices.map((device) => (
        <div className="receiver" key={device.id}>
          <RadioTower size={19} />
          {device.name}
          <span className={device.offline ? 'offline' : 'online'}>
            {device.offline ? '离线' : '在线'}
          </span>
        </div>
      ))}
    </Page>
  )
}
