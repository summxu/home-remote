import { useEffect, useRef, useState } from 'react'
import { useNavigate, useOutletContext, useParams } from 'react-router'
import { Radio, CircleCheck, CircleAlert, RotateCw, Play } from 'lucide-react'
import { api, type Key, type Learning, type Receiver, type Remote } from './api'
import { Page, errorMessage, send } from './ui'
import type { RemoteContext } from './RemoteEditor'

type Props = {
  remote: Pick<Remote, 'id' | 'name'>
  button?: Key
  devices: Receiver[]
}

function stop(id: string) {
  void api('learning/' + id + '/stop', 'POST').catch(() => {})
}

export default function LearningPage() {
  const { remote, devices } = useOutletContext<RemoteContext>()
  const { buttonId } = useParams()
  const button = remote.buttons.find((b) => b.id === buttonId)
  if (!button && buttonId !== 'new') throw new Response(null, { status: 404 })
  return <LearningForm key={buttonId} remote={remote} button={button} devices={devices} />
}

function LearningForm({ remote, button, devices }: Props) {
  const navigate = useNavigate()
  const back = '/remotes/' + remote.id
  const [message, setMessage] = useState('')
  const [name, setName] = useState(button?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState<Learning>()
  const [seconds, setSeconds] = useState(30)
  const session = useRef<string | undefined>(undefined)
  const mounted = useRef(false)
  const waiting = state?.phase === 'waiting'
  const success = state?.phase === 'success'
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (session.current) stop(session.current)
    }
  }, [])
  const listening = waiting ? state.id : undefined
  useEffect(() => {
    if (!listening) return
    const stream = new EventSource('/api/learning/' + listening + '/events')
    const deadline = Date.now() + (state?.remaining ?? 30000)
    const timer = window.setInterval(
      () => setSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000))),
      250,
    )
    stream.onmessage = (event) => {
      if (session.current !== listening) return
      const update: Learning = JSON.parse(event.data)
      if (update.phase !== 'waiting') stream.close()
      setState(update)
    }
    stream.onerror = () => {
      if (session.current === listening) {
        abandon()
        setMessage('学习连接中断，请重试')
      }
    }
    return () => {
      stream.close()
      window.clearInterval(timer)
    }
  }, [listening])

  function abandon() {
    if (session.current) stop(session.current)
    session.current = undefined
    setState(undefined)
  }
  async function start() {
    if (!name.trim()) return setMessage('请输入按键名称')
    abandon()
    setMessage('')
    setBusy(true)
    try {
      const result = await api<Learning>('learning/start', 'POST')
      if (!mounted.current) return stop(result.id)
      session.current = result.id
      setState(result)
      setSeconds(Math.ceil(result.remaining / 1000))
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }
  async function save(more: boolean) {
    if (!name.trim()) return setMessage('请输入按键名称')
    setBusy(true)
    try {
      await api(button ? 'buttons/' + button.id : 'buttons', button ? 'PUT' : 'POST', {
        name,
        remoteId: remote.id,
        sessionId: success ? state.id : undefined,
      })
      session.current = undefined
      setState(undefined)
      if (more) {
        setMessage('按键已保存')
        setName('')
      } else if (mounted.current) await navigate(back, { replace: true })
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Page title={(button ? '编辑' : '添加') + '按键'} back={back}>
      <p className="subtitle">{remote.name} · Tuya 局域网</p>
      <label>
        按键名称
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={12}
          placeholder="例如，电源"
          disabled={waiting || busy}
        />
      </label>
      {!state ? (
        <div className="hint">
          <Radio size={20} />
          <span>
            {button
              ? '当前绑定 ' +
                (devices.find((d) => d.id === button.deviceId)?.name || '已移除的设备')
              : '所有红外设备将同时监听，自动绑定最先收到信号的设备。'}
          </span>
        </div>
      ) : waiting ? (
        <div className="capture" role="status">
          <Radio className="pulse" size={48} />
          <h3>正在学习 · {seconds} 秒</h3>
          <p>请对准红外设备，按下实体遥控器的按键</p>
          {devices.map((d) => (
            <div key={d.id} className="line">
              {d.name}
              <small>{state.offline.includes(d.id) ? '离线' : '等待接收'}</small>
            </div>
          ))}
        </div>
      ) : success ? (
        <div className="capture" role="status">
          <CircleCheck color="#13af83" size={48} />
          <h3>学习成功</h3>
          <p>接收设备 · {devices.find((d) => d.id === state.winner)?.name}</p>
          <button
            className="soft wide"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setMessage(await send('learning/' + state.id + '/test', name))
              setBusy(false)
            }}
          >
            <Play size={16} />
            测试发送
          </button>
        </div>
      ) : (
        <div className="hint" role="alert">
          <CircleAlert />
          {state.phase === 'timeout' ? '学习超时，请重试' : '红外设备不可用，请检查配置'}
        </div>
      )}
      {message && (
        <p role="status" className="feedback">
          {message}
        </p>
      )}
      <div className="bottom">
        {waiting ? (
          <button className="soft wide" onClick={abandon}>
            取消学习
          </button>
        ) : (
          <>
            <button
              className={button || success ? 'soft' : 'primary wide'}
              disabled={busy}
              onClick={start}
            >
              {(button || state) && <RotateCw size={16} />}
              {button || state ? '重新学习' : '开始学习'}
            </button>
            {(button || success) && (
              <button className="primary" disabled={busy} onClick={() => save(!button)}>
                {button ? '保存' : '保存并继续'}
              </button>
            )}
          </>
        )}
      </div>
      {success && !button && (
        <button className="link wide" disabled={busy} onClick={() => save(false)}>
          保存并完成
        </button>
      )}
    </Page>
  )
}
