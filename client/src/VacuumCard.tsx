import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import {
  AlarmClock, ArrowDown, ArrowUp, BatteryCharging, CornerUpLeft, CornerUpRight,
  Pause, Play, SlidersHorizontal, Square, X,
} from 'lucide-react'
import { cleaning, movement, suction, type VacuumAction } from '../../shared/vacuum'
import { api, type Home } from './api'
import { errorMessage } from './ui'

const main = { start: Play, pause: Pause, dock: BatteryCharging }
const arrows = { forward: ArrowUp, left: CornerUpLeft, stop: Square, right: CornerUpRight, back: ArrowDown }
const labels = { ...cleaning, ...suction, ...movement }
const levels = Object.keys(suction) as (keyof typeof suction)[]

export function VacuumCard({ vacuum }: { vacuum: Home['vacuum'] }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [visible, setVisible] = useState(false)
  const [result, setResult] = useState('')
  const [busy, setBusy] = useState<VacuumAction | null>(null)
  const [level, setLevel] = useState<string>()
  const sequence = useRef(0)

  useEffect(() => {
    if (visible) dialog.current?.showModal()
  }, [visible])

  async function open() {
    setVisible(true)
    if (!vacuum.configured) return
    const id = ++sequence.current
    setLevel(undefined)
    setResult('正在读取吸力…')
    try {
      const data = await api<{ level: number }>('vacuum/suction')
      if (id !== sequence.current) return
      setLevel(levels[data.level])
      setResult('')
    } catch (error) {
      if (id === sequence.current) setResult(errorMessage(error))
    }
  }

  async function execute(action: VacuumAction) {
    if (busy && action !== 'stop') return
    const id = ++sequence.current
    setBusy(action)
    setResult('正在发送…')
    try {
      await api('vacuum/execute', 'POST', { action })
      if (id !== sequence.current) return
      if (Object.hasOwn(suction, action)) setLevel(action)
      setResult('已下发「' + labels[action] + '」')
    } catch (error) {
      if (id === sequence.current) setResult(errorMessage(error))
    } finally {
      if (id === sequence.current) setBusy(null)
    }
  }

  return (
    <article className="card vacuum">
      <div className="cover">
        <div className="caption">
          <h2>{vacuum.name}</h2>
          <p className="key-result" role="status" title={result}>
            {vacuum.configured ? result || 'Wi-Fi · 米家' : '待配置 · 点击配置查看说明'}
          </p>
        </div>
        {vacuum.configured ? (
          <Link className="manage" to="/schedules/new?remote=vacuum" aria-label="添加机器人定时任务">
            <AlarmClock size={17} />定时
          </Link>
        ) : (
          <button className="manage" onClick={open}><SlidersHorizontal size={17} />配置</button>
        )}
      </div>
      <div className="keys">
        {(Object.keys(main) as (keyof typeof main)[]).map((key) => {
          const Icon = main[key]
          return (
            <button key={key} disabled={!vacuum.configured || !!busy}
              className={busy === key ? 'pressed' : ''} onClick={() => execute(key)}>
              <Icon size={21} />
              <span className={key === 'dock' ? 'long' : ''}>{cleaning[key]}</span>
            </button>
          )
        })}
        <button disabled={!vacuum.configured || !!busy} onClick={open} aria-haspopup="dialog">
          <SlidersHorizontal size={21} /><span>吸力遥控</span>
        </button>
      </div>
      {visible && <dialog ref={dialog} className="vacuum-dialog" aria-labelledby="vacuum-title"
        onClose={() => setVisible(false)}>
        <div className="line">
          <h2 id="vacuum-title">{vacuum.name}</h2>
          <button className="icon" aria-label="关闭" onClick={() => dialog.current?.close()}>
            <X size={20} />
          </button>
        </div>
        {!vacuum.configured ? (
          <p>请在服务端 server/config/xiaomi.local.ts 填写机器人的局域网 IP 和 32 位十六进制 Token，保存后重启服务。</p>
        ) : (
          <>
            <h3>调节吸力</h3>
            <div className="options">
              {levels.map((key) => (
                <button key={key} disabled={!!busy} aria-pressed={level === key}
                  onClick={() => execute(key)}>{suction[key]}</button>
              ))}
            </div>
            <h3>遥控移动</h3>
            <p>请在视线内点按，每次约 0.45 秒。若未停下，请按机身按键。</p>
            <div className="dpad">
              {(Object.keys(arrows) as (keyof typeof arrows)[]).map((key) => {
                const Icon = arrows[key]
                return (
                  <button key={key} className={key} aria-label={movement[key]} title={movement[key]}
                    disabled={!!busy && key !== 'stop'} onClick={() => execute(key)}>
                    <Icon size={22} />
                  </button>
                )
              })}
            </div>
            <p role="status">{result}</p>
          </>
        )}
      </dialog>}
    </article>
  )
}
