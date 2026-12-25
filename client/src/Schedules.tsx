import { useState, useEffect } from 'react'
import { Link, useNavigate, useOutletContext, useSearchParams, useRevalidator } from 'react-router'
import { AlarmClock, Pencil, Plus, Trash2 } from 'lucide-react'
import { api, type Home, type Remote } from './api'
import { DeletePage, Page, errorMessage } from './ui'
import { cleaning, suction, type ScheduledAction } from '../../shared/vacuum'
import type { Route } from './+types/Schedules'

type Task = {
  id: string
  buttonId: string | null
  vacuumAction: ScheduledAction | null
  date: string | null
  time: string
  days: number[]
  enabled: boolean
  nextRun: string | null
  lastRun: string | null
  lastStatus: string | null
  lastResult: string | null
}
type ScheduleData = { tasks: Task[]; now: string; timeZone: string }
const labels = ['一', '二', '三', '四', '五', '六', '日']
const daily = [1, 2, 3, 4, 5, 6, 7]
const weekdays = [1, 2, 3, 4, 5]
const presets = ['单次', '每天', '工作日', '自选']
function preset(task: Task) {
  return task.date
    ? '单次'
    : task.days.length === 7
      ? '每天'
      : task.days.join() === weekdays.join()
        ? '工作日'
        : '自选'
}
function describe(task: Task) {
  const repeat = preset(task)
  return (
    task.date ||
    (repeat === '自选' ? '周' + task.days.map((d) => labels[d - 1]).join('、') : repeat)
  )
}
function format(value: string) {
  return value.replace('T', ' ')
}
type Target = Pick<Remote, 'id' | 'name'> & {
  buttons: { id: string; name: string }[]
  unavailable?: boolean
}
function actionId(task: Task) {
  return task.vacuumAction ?? task.buttonId
}
function findTarget(available: Target[], task: Task) {
  return available.find((r) => r.buttons.some((b) => b.id === actionId(task)))
}
const vacuumButtons = [
  ...Object.entries(cleaning).map(([id, name]) => ({ id, name })),
  ...Object.entries(suction).map(([id, name]) => ({ id, name: name + '吸力' })),
]
function draftFor(remote: Target, now: string, task?: Task, reschedule = false) {
  const soon = new Date(Date.parse(now + ':00Z') + 300000).toISOString()
  return {
    id: task?.id ?? '',
    remoteId: remote.id,
    buttonId: (task && actionId(task)) ?? remote.buttons[0].id,
    time: reschedule ? soon.slice(11, 16) : (task?.time ?? soon.slice(11, 16)),
    date: reschedule ? soon.slice(0, 10) : (task?.date ?? soon.slice(0, 10)),
    days: task?.days.length ? task.days : weekdays,
    enabled: reschedule || (task?.enabled ?? true),
    repeat: task ? preset(task) : '单次',
  }
}
type Draft = ReturnType<typeof draftFor>
export const meta = () => [{ title: '定时任务 · 智家遥控' }]
export function loader({ context }: Route.LoaderArgs): ScheduleData {
  return context.app.tasks.snapshot()
}

export default function Schedules({ loaderData: data, params }: Route.ComponentProps) {
  const { vacuum, remotes } = useOutletContext<Home>()
  const available: Target[] = remotes.filter((r) => r.buttons.length)
  if (vacuum.configured || data.tasks.some((t) => t.vacuumAction)) {
    available.push({
      id: 'vacuum', name: vacuum.name, buttons: vacuumButtons, unavailable: !vacuum.configured,
    })
  }
  const [search] = useSearchParams()
  const remoteId = search.get('remote')
  const { taskId, operation } = params
  const subtitle = <p className="subtitle">按服务端时间执行 · {data.timeZone} · 局域网</p>
  if (!taskId && !remoteId) {
    return (
      <Page title="定时任务">
        {subtitle}
        <TaskList data={data} available={available} />
      </Page>
    )
  }
  const task = data.tasks.find((item) => item.id === taskId)
  const remote = task
    ? findTarget(available, task)
    : remoteId
      ? available.find((r) => r.id === remoteId)
      : available.find((r) => !r.unavailable)
  if (
    (!task && taskId && taskId !== 'new') ||
    (operation && (!task || !['delete', 'reschedule'].includes(operation)))
  ) {
    throw new Response(null, { status: 404 })
  }
  if (!remote) {
    return (
      <Page title="定时任务" back="/schedules">
        请先配置机器人或为遥控器添加按键。
      </Page>
    )
  }
  if (task && operation === 'delete') {
    const button = remote.buttons.find((b) => b.id === actionId(task))
    return (
      <DeletePage title="删除定时任务" back="/schedules" path={'schedules/' + task.id}>
        确定删除「{remote.name} · {button?.name}」的定时任务吗？执行时间为 {describe(task)}{' '}
        {task.time}。
      </DeletePage>
    )
  }
  return (
    <Page
      title={task ? '编辑定时任务' : '添加定时任务'}
      back={remoteId && !task ? (remoteId === 'vacuum' ? '/' : '/remotes/' + remote.id) : '/schedules'}
    >
      {subtitle}
      <TaskForm
        key={taskId + '-' + operation + '-' + remote.id}
        available={available}
        initial={draftFor(remote, data.now, task, operation === 'reschedule')}
      />
    </Page>
  )
}

function TaskList({ data, available }: { data: ScheduleData; available: Target[] }) {
  const { revalidate } = useRevalidator()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (busy) return
    const interval = window.setInterval(() => {
      if (!document.hidden) void revalidate()
    }, 5000)
    return () => window.clearInterval(interval)
  }, [busy, revalidate])

  async function toggle(task: Task) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api('schedules/' + task.id, 'PATCH', { enabled: !task.enabled })
      await revalidate()
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="schedules">
      {!data.tasks.length && (
        <div className="no-tasks">
          <AlarmClock size={40} />
          <h3>暂无定时任务</h3>
          <p>
            {available.length
              ? '选择设备和操作，到点自动执行。'
              : '请先配置机器人或学习红外按键。'}
          </p>
        </div>
      )}
      {data.tasks.map((task) => {
        const remote = findTarget(available, task)
        const action = remote
          ? remote.name + ' · ' + remote.buttons.find((b) => b.id === actionId(task))?.name
          : '请刷新遥控器列表'
        const expired = task.date && !task.enabled && task.date + 'T' + task.time <= data.now
        return (
          <div className="task" key={task.id}>
            <div className="row">
              <b className={task.enabled ? '' : 'paused'}>{task.time}</b>
              <span>{describe(task)}</span>
              {expired ? (
                <Link className="reschedule" to={task.id + '/reschedule'}>
                  重新安排
                </Link>
              ) : (
                <button
                  className="toggle"
                  role="switch"
                  aria-label={action + ' ' + task.time}
                  aria-checked={task.enabled}
                  disabled={busy}
                  onClick={() => toggle(task)}
                />
              )}
            </div>
            <div className="row">
              <strong>{action}</strong>
              <Link className="icon" aria-label="编辑任务" to={task.id}>
                <Pencil size={17} />
              </Link>
              <Link className="icon danger" aria-label="删除任务" to={task.id + '/delete'}>
                <Trash2 size={17} />
              </Link>
            </div>
            <small>
              {task.nextRun
                ? '下次执行 ' + format(task.nextRun)
                : expired
                  ? '单次任务已结束'
                  : '已暂停'}
            </small>
            {task.lastRun && (
              <small className={task.lastStatus ?? ''}>
                上次 {format(task.lastRun)} · {task.lastResult}
              </small>
            )}
          </div>
        )
      })}

      {error && <p role="alert">{error}</p>}
      <div className="bottom">
        {available.some((r) => !r.unavailable) ? (
          <Link className="primary" to="new">
            <Plus size={18} />
            添加定时任务
          </Link>
        ) : (
          <Link className="soft" to="/">
            返回首页
          </Link>
        )}
      </div>
    </div>
  )
}

function TaskForm({ initial, available }: { initial: Draft; available: Target[] }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState(initial)
  const selected = available.find((r) => r.id === draft.remoteId)
  async function save() {
    if (busy) return
    const { id, buttonId, time, date, days, repeat, enabled } = draft
    if (!selected?.buttons.some((b) => b.id === buttonId)) return setError('请选择按键')
    if (repeat === '自选' && !days.length) return setError('请至少选择一个星期')
    if (!time || (repeat === '单次' && !date)) return setError('请填写执行时间和日期')
    setBusy(true)
    try {
      await api(id ? 'schedules/' + id : 'schedules', id ? 'PUT' : 'POST', {
        ...(selected.id === 'vacuum' ? { vacuumAction: buttonId } : { buttonId }),
        time,
        enabled,
        date: repeat === '单次' ? date : null,
        days:
          repeat === '每天'
            ? daily
            : repeat === '工作日'
              ? weekdays
              : repeat === '自选'
                ? days
                : [],
      })
      await navigate('/schedules', { replace: true })
    } catch (error) {
      setError(errorMessage(error))
      setBusy(false)
    }
  }

  return (
    <form
      className="schedules"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <label>
        设备
        <select
          value={draft.remoteId}
          onChange={(e) => {
            const target = available.find((r) => r.id === e.target.value)!
            setDraft({ ...draft, remoteId: target.id, buttonId: target.buttons[0].id })
          }}
        >
          {available.map((r) => (
            <option key={r.id} value={r.id} disabled={r.unavailable}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
      {selected?.unavailable && <p role="alert">机器人尚未配置，请先填写服务端配置。</p>}
      <div className="label">{selected?.id === 'vacuum' ? '执行操作' : '执行按键'}</div>
      <div className="options">
        {selected?.buttons.map((key) => (
          <button
            type="button"
            key={key.id}
            aria-pressed={key.id === draft.buttonId}
            onClick={() => setDraft({ ...draft, buttonId: key.id })}
          >
            {key.name}
          </button>
        ))}
      </div>
      <label>
        执行时间
        <input
          type="time"
          value={draft.time}
          onChange={(e) => setDraft({ ...draft, time: e.target.value })}
          required
        />
      </label>
      <div className="label">重复</div>
      <div className="options">
        {presets.map((repeat) => (
          <button
            type="button"
            key={repeat}
            aria-pressed={repeat === draft.repeat}
            onClick={() => setDraft({ ...draft, repeat })}
          >
            {repeat}
          </button>
        ))}
      </div>
      {draft.repeat === '单次' && (
        <label>
          执行日期
          <input
            type="date"
            value={draft.date}
            onChange={(e) => setDraft({ ...draft, date: e.target.value })}
            required
          />
        </label>
      )}
      {draft.repeat === '自选' && (
        <div className="options week">
          {labels.map((label, i) => {
            const day = i + 1,
              active = draft.days.includes(day)
            return (
              <button
                key={label}
                type="button"
                aria-label={'周' + label}
                aria-pressed={active}
                onClick={() =>
                  setDraft({
                    ...draft,
                    days: active ? draft.days.filter((d) => d !== day) : [...draft.days, day],
                  })
                }
              >
                {label}
              </button>
            )
          })}
        </div>
      )}
      {draft.repeat === '工作日' && <small>每周一至周五，不区分法定节假日。</small>}
      <div className="row enable">
        启用任务
        <button
          type="button"
          className="toggle"
          role="switch"
          aria-label="启用任务"
          aria-checked={draft.enabled}
          onClick={() => setDraft({ ...draft, enabled: !draft.enabled })}
        />
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="bottom">
        <button type="submit" className="primary" disabled={busy || selected?.unavailable}>
          保存任务
        </button>
      </div>
    </form>
  )
}
