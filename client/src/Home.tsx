import { useState, useEffect } from 'react'
import { Link, useOutletContext } from 'react-router'
import { AlarmClock, ChevronRight, Plus, Settings2 } from 'lucide-react'
import type { Home, Key, Remote } from './api'
import { keyIcon, isPower } from './icons'
import { send } from './ui'

export const meta = () => [{ title: '智家遥控' }]

function KeyButton({ button, onResult }: { button: Key; onResult: (message: string) => void }) {
  const [pending, setPending] = useState(false)
  const Icon = keyIcon(button.name)
  async function press() {
    if (pending) return
    setPending(true)
    onResult(await send('buttons/' + button.id + '/send', button.name))
    setPending(false)
  }
  return (
    <button className={pending ? 'pressed' : isPower(button.name) ? 'power' : ''} onClick={press}>
      <Icon size={21} />
      <span className={button.name.length > 4 ? 'long' : ''}>{button.name}</span>
    </button>
  )
}

function RemoteCard({ remote }: { remote: Remote }) {
  const [result, setResult] = useState('')
  useEffect(() => {
    if (!result) return
    const timer = window.setTimeout(() => setResult(''), 2600)
    return () => window.clearTimeout(timer)
  }, [result])
  const path = '/remotes/' + remote.id
  return (
    <article className={'card ' + remote.icon}>
      <div className="cover">
        <div className="caption">
          <h2>{remote.name}</h2>
          <p className="key-result" role="status">
            {result}
          </p>
        </div>
        <Link className="manage" aria-label={'管理' + remote.name} to={path}>
          <Settings2 size={17} />
          管理
        </Link>
      </div>
      {remote.buttons.length ? (
        <div className="keys">
          {remote.buttons.map((key) => (
            <KeyButton key={key.id} button={key} onResult={setResult} />
          ))}
        </div>
      ) : (
        <Link className="blank" to={path + '/keys/new'}>
          <Plus size={18} />
          添加按键
        </Link>
      )}
    </article>
  )
}

export default function RemoteHome() {
  const home = useOutletContext<Home>()
  const online = home.devices.filter((d) => !d.offline).length
  return (
    <main className="wrap">
      <div className="title">
        <h1>
          <Link className="status" to="/devices">
            红外设备
            <span className={online ? 'online' : 'offline'}>{online} 台在线</span>
            <ChevronRight size={18} />
          </Link>
        </h1>
        <div className="home-actions">
          <Link className="tasks-link" to="/schedules">
            <AlarmClock size={18} />
            定时任务
          </Link>
          <Link className="primary" aria-label="添加遥控器" to="/remotes/new">
            <Plus size={19} />
            <span>添加遥控器</span>
          </Link>
        </div>
      </div>
      {!home.remotes.length && <div className="empty">添加第一个遥控器，开始学习按键</div>}
      <section className="cards" aria-label="遥控器">
        {home.remotes.map((remote) => (
          <RemoteCard key={remote.id} remote={remote} />
        ))}
      </section>
    </main>
  )
}
