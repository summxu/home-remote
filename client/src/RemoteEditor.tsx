import { useState } from 'react'
import { Link, useNavigate, useOutlet, useOutletContext } from 'react-router'
import { AlarmClock, Pencil, Plus, Trash2 } from 'lucide-react'
import { api, type Home, type Remote } from './api'
import { appliances } from './icons'
import { Page, errorMessage } from './ui'
import type { Route } from './+types/RemoteEditor'

export type RemoteContext = { remote: Remote; devices: Home['devices'] }
export const meta = ({ params }: Route.MetaArgs) => [
  { title: (params.remoteId === 'new' ? '添加' : '管理') + '遥控器 · 智家遥控' },
]

export default function RemoteEditor({ params }: Route.ComponentProps) {
  const { remotes } = useOutletContext<Home>()
  const remote = remotes.find((r) => r.id === params.remoteId)
  if (!remote && params.remoteId !== 'new') throw new Response(null, { status: 404 })
  return <Editor key={params.remoteId} remote={remote} />
}

function Editor({ remote }: { remote?: Remote }) {
  const { devices } = useOutletContext<Home>()
  const navigate = useNavigate()
  const [name, setName] = useState(remote?.name ?? '')
  const [icon, setIcon] = useState(remote?.icon ?? 'tv')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const child = useOutlet({ remote, devices })
  if (child) {
    if (!remote) throw new Response(null, { status: 404 })
    return child
  }

  async function save(addKey = false) {
    if (saving) return
    if (!name.trim()) return setError('请输入遥控器名称')
    setSaving(true)
    try {
      const result = await api(
        remote ? 'remotes/' + remote.id : 'remotes',
        remote ? 'PUT' : 'POST',
        { name, icon },
      )
      await navigate(addKey ? '/remotes/' + result.id + '/keys/new' : '/', { replace: true })
    } catch (error) {
      setError(errorMessage(error))
      setSaving(false)
    }
  }
  return (
    <Page title={remote ? '管理遥控器' : '添加遥控器'}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label>
          遥控器名称
          <input
            value={name}
            maxLength={24}
            placeholder="例如，客厅电视"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="label">设备类型</div>
        <div className="choices">
          {appliances.map(([id, title, Icon]) => (
            <button type="button" key={id} aria-pressed={icon === id} onClick={() => setIcon(id)}>
              <Icon />
              {title}
            </button>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="bottom">
          {!remote && (
            <button className="soft" type="button" disabled={saving} onClick={() => save(true)}>
              <Plus size={17} />
              保存并添加按键
            </button>
          )}
          <button className="primary" type="submit" disabled={saving}>
            保存
          </button>
        </div>
      </form>
      {remote && (
        <>
          <div className="key-heading">
            <h2>遥控按键</h2>
            <Link className="link" to="keys/new">
              <Plus size={17} />
              添加按键
            </Link>
          </div>
          {remote.buttons.map((key) => (
            <div className="edit-key" key={key.id}>
              <Link to={'keys/' + key.id}>
                <b>{key.name}</b>
                <small>{devices.find((d) => d.id === key.deviceId)?.name ?? '设备已移除'}</small>
                <Pencil size={16} />
              </Link>
              <Link
                className="icon danger"
                aria-label={'删除' + key.name}
                to={'keys/' + key.id + '/delete'}
              >
                <Trash2 size={17} />
              </Link>
            </div>
          ))}
          <div className="remote-actions">
            {remote.buttons.length ? (
              <Link className="soft" to={'/schedules/new?remote=' + remote.id}>
                <AlarmClock size={17} />
                添加定时任务
              </Link>
            ) : (
              <small>学习按键后可添加定时任务</small>
            )}
            <Link className="link danger" to="delete">
              <Trash2 size={17} />
              删除遥控器
            </Link>
          </div>
        </>
      )}
    </Page>
  )
}
