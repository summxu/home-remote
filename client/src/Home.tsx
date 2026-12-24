import { useState, useEffect } from 'react'
import { Link, Outlet, useNavigate, useRevalidator } from 'react-router'
import {
  Ellipsis,
  Plus,
  Radio,
  FlaskConical,
  Pencil,
  Trash2,
  ChevronDown,
  RadioTower,
  AlarmClock,
} from 'lucide-react'
import { api, type Home, type Remote, type Key } from './api'
import { appliances, keyIcon, isPower } from './icons'
import { Dialog, Popover, Notice, notify, report, send } from './ui'
import { LearningPopup } from './LearningPopup'
import type { Route } from './+types/Home'

export const meta = () => [{ title: '智家遥控' }]
export function loader({ context }: Route.LoaderArgs): Home {
  return context.app.home()
}
type Draft = Pick<Remote, 'id' | 'name' | 'icon'>
function KeyButton({ button, device }: { button: Key; device: string }) {
  const [pending, setPending] = useState(false)
  const Icon = keyIcon(button.name)
  async function press() {
    if (pending) return
    setPending(true)
    await send('buttons/' + button.id + '/send', button.name)
    setPending(false)
  }
  return (
    <button
      title={button.name + ' · ' + device}
      className={pending ? 'pressed' : isPower(button.name) ? 'power' : ''}
      onClick={press}
    >
      <Icon size={21} />
      <span className={button.name.length > 4 ? 'long' : ''}>{button.name}</span>
    </button>
  )
}

export default function RemoteHome({ loaderData: home }: Route.ComponentProps) {
  const { revalidate } = useRevalidator()
  const navigate = useNavigate()
  const [draft, setDraft] = useState<Draft>()
  const [saving, setSaving] = useState(false)
  const [learning, setLearning] = useState<{ remote: Draft; button?: Key }>()
  const selected = home.remotes.find((r) => r.id === draft?.id)
  const online = home.devices.filter((d) => !d.offline).length
  useEffect(() => {
    const refresh = () => void revalidate()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [revalidate])
  function device(id: string) {
    return home.devices.find((d) => d.id === id)?.name ?? '设备已移除'
  }
  function source(remote: Remote) {
    const ids = new Set(remote.buttons.map((b) => b.deviceId))
    return ids.size > 1
      ? ids.size + ' 个红外设备'
      : ids.size
        ? device(remote.buttons[0].deviceId)
        : '尚未学习'
  }
  async function save(add = false) {
    if (!draft || saving) return
    if (!draft.name.trim()) return notify('请输入遥控器名称')
    setSaving(true)
    try {
      const { id, name, icon } = draft
      const result = await api(id ? 'remotes/' + id : 'remotes', id ? 'PUT' : 'POST', { name, icon })
      const remote = { id: id || result.id, name, icon }
      setDraft(add ? remote : undefined)
      if (add) setLearning({ remote })
      await revalidate()
    } catch (error) {
      report(error)
    } finally {
      setSaving(false)
    }
  }
  async function remove(type: 'remotes' | 'buttons', item: Remote | Key) {
    const message =
      type === 'remotes'
        ? '所有按键和关联定时任务将一并删除。'
        : '关联定时任务也会删除，恢复按键需要重新学习。'
    if (!window.confirm('删除「' + item.name + '」？' + message)) return
    try {
      await api(type + '/' + item.id, 'DELETE')
      await revalidate()
    } catch (error) {
      report(error)
    }
  }
  return (
    <>
      <header className="bar">
        <div className="wrap bar-content">
          <div className="brand">
            <img src="/logo.svg" width="38" height="38" alt="" />
            智家遥控
          </div>
          <div className="info">
            <span className="mode">
              <FlaskConical size={15} />
              模拟模式
            </span>
            <Popover
              className="status"
              label={online + ' 个红外设备'}
              trigger={
                <>
                  <i className={online ? '' : 'off'} />
                  {online} 个红外设备
                  <ChevronDown size={15} />
                </>
              }
            >
              <div className="receivers">
                <strong>红外设备</strong>
                {home.devices.map((d) => (
                  <div key={d.id}>
                    <RadioTower size={17} />
                    {d.name}
                    <small className={d.offline ? 'offline' : ''}>{d.offline ? '离线' : '在线'}</small>
                  </div>
                ))}
              </div>
            </Popover>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="title">
          <h1>
            我的遥控器<span>{home.remotes.length}</span>
          </h1>
          <div className="home-actions">
            <Link className="tasks-link" to="/schedules" preventScrollReset>
              <AlarmClock size={18} />
              定时任务
            </Link>
            <button
              className="primary"
              aria-label="添加遥控器"
              onClick={() => setDraft({ id: '', name: '', icon: 'tv' })}
            >
              <Plus size={19} />
              <span>添加遥控器</span>
            </button>
          </div>
        </div>
        {!home.remotes.length && <div className="empty">添加第一个遥控器，开始学习按键</div>}
        <section className="cards">
          {home.remotes.map((remote) => {
            const Symbol = appliances.find((a) => a[0] === remote.icon)?.[2]
            return (
              <article key={remote.id} className={'card ' + remote.icon}>
                <div className="cover">
                  <div className="caption">
                    <h2 title={remote.name}>{remote.name}</h2>
                    <span>
                      <Radio size={16} />
                      {source(remote)}
                    </span>
                  </div>
                  {['ac', 'tv', 'speaker', 'fan', 'lamp', 'projector'].includes(remote.icon) ? (
                    <img className="art" src={'/' + remote.icon + '.svg'} alt="" />
                  ) : (
                    Symbol && <Symbol className="art alt" />
                  )}
                  <Popover
                    className="more"
                    label={remote.name + '更多操作'}
                    trigger={<Ellipsis size={21} />}
                  >
                    <div className="actions">
                      <button onClick={() => setLearning({ remote })}>
                        <Plus size={17} />
                        添加按键
                      </button>
                      <button
                        onClick={() =>
                          remote.buttons.length
                            ? navigate('/schedules?remote=' + remote.id, { preventScrollReset: true })
                            : notify('请先给遥控器添加按键')
                        }
                      >
                        <AlarmClock size={17} />
                        添加定时任务
                      </button>
                      <button onClick={() => setDraft(remote)}>
                        <Pencil size={17} />
                        编辑遥控器
                      </button>
                      <button className="danger" onClick={() => remove('remotes', remote)}>
                        <Trash2 size={17} />
                        删除遥控器
                      </button>
                    </div>
                  </Popover>
                </div>
                {remote.buttons.length ? (
                  <div className="keys">
                    {remote.buttons.map((key) => (
                      <KeyButton key={key.id} button={key} device={device(key.deviceId)} />
                    ))}
                  </div>
                ) : (
                  <button className="blank" onClick={() => setLearning({ remote })}>
                    <Plus size={18} />
                    添加按键
                  </button>
                )}
              </article>
            )
          })}
        </section>
      </main>
      {draft && (
        <Dialog
          title={(draft.id ? '编辑' : '添加') + '遥控器'}
          close={() => setDraft(undefined)}
          busy={saving}
        >
          <label>
            遥控器名称
            <input
              value={draft.name}
              maxLength={24}
              placeholder="例如，客厅电视"
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) void save()
              }}
            />
          </label>
          <div className="label">设备图标</div>
          <div className="choices">
            {appliances.map(([id, name, Icon]) => (
              <button
                key={id}
                aria-pressed={draft.icon === id}
                onClick={() => setDraft({ ...draft, icon: id })}
              >
                <Icon />
                {name}
              </button>
            ))}
          </div>
          {draft.id && <div className="label">遥控按键</div>}
          {selected?.buttons.map((key) => (
            <div className="edit-key" key={key.id}>
              <button onClick={() => setLearning({ remote: draft, button: key })}>
                <b>{key.name}</b>
                <small>{device(key.deviceId)}</small>
                <Pencil size={16} />
              </button>
              <button
                className="icon danger"
                aria-label={'删除' + key.name}
                onClick={() => remove('buttons', key)}
              >
                <Trash2 size={17} />
              </button>
            </div>
          ))}
          <div className="bottom">
            <button
              className="soft"
              disabled={saving}
              onClick={() => (draft.id ? setLearning({ remote: draft }) : save(true))}
            >
              <Plus size={17} />
              {draft.id ? '添加按键' : '保存并添加按键'}
            </button>
            <button className="primary" disabled={saving} onClick={() => save()}>
              保存
            </button>
          </div>
        </Dialog>
      )}
      {learning && (
        <LearningPopup {...learning} devices={home.devices} close={() => setLearning(undefined)} />
      )}
      <Outlet context={home} />
      <Notice />
    </>
  )
}
