import { useState, useEffect } from 'react'
import { useNavigate, useOutletContext, useSearchParams, useRevalidator } from 'react-router'
import { AlarmClock, ChevronLeft, Pencil, Plus, Trash2 } from 'lucide-react'
import { api, type Home, type Remote } from './api'
import { Dialog, notify, report } from './ui'
import type { Route } from './+types/Schedules'

type Task = {
  id: string
  buttonId: string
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
    task.date || (repeat === '自选' ? '周' + task.days.map((d) => labels[d - 1]).join('、') : repeat)
  )
}
function format(value: string) {
  return value.replace('T', ' ')
}
function draftFor(remote: Remote, now: string, task?: Task, reschedule = false) {
  const soon = new Date(Date.parse(now + ':00Z') + 300000).toISOString()
  return {
    id: task?.id ?? '',
    remoteId: remote.id,
    buttonId: task?.buttonId ?? remote.buttons[0].id,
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

export default function Schedules({ loaderData: data }: Route.ComponentProps) {
  const { remotes } = useOutletContext<Home>()
  const available = remotes.filter((r) => r.buttons.length)
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { revalidate } = useRevalidator()
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<Draft | undefined>(() => {
    const target = available.find((r) => r.id === params.get('remote'))
    return target ? draftFor(target, data.now) : undefined
  })
  const selected = available.find((r) => r.id === draft?.remoteId)
  const editing = !!draft
  useEffect(() => {
    if (editing || busy) return
    const interval = window.setInterval(() => {
      if (!document.hidden) void revalidate()
    }, 5000)
    return () => window.clearInterval(interval)
  }, [editing, busy, revalidate])
  function back() {
    setDraft(undefined)
    if (params.has('remote')) setParams({}, { replace: true, preventScrollReset: true })
    else void revalidate()
  }
  async function change(path: string, method: string, body?: unknown) {
    if (busy) return
    setBusy(true)
    try {
      await api('schedules' + path, method, body)
      if (draft) {
        notify('定时任务已保存')
        back()
      } else await revalidate()
    } catch (error) {
      report(error)
    } finally {
      setBusy(false)
    }
  }
  function save() {
    if (!draft) return
    const { id, buttonId, time, date, days, repeat, enabled } = draft
    if (!selected?.buttons.some((b) => b.id === buttonId)) return notify('请选择按键')
    if (repeat === '自选' && !days.length) return notify('请至少选择一个星期')
    void change(id ? '/' + id : '', id ? 'PUT' : 'POST', {
      buttonId,
      time,
      enabled,
      date: repeat === '单次' ? date : null,
      days: repeat === '每天' ? daily : repeat === '工作日' ? weekdays : repeat === '自选' ? days : [],
    })
  }
  return (
    <Dialog
      title={draft ? (draft.id ? '编辑定时任务' : '添加定时任务') : '定时任务'}
      className="schedules"
      busy={busy}
      back={
        draft && (
          <button className="icon" aria-label="返回任务列表" disabled={busy} onClick={back}>
            <ChevronLeft />
          </button>
        )
      }
      close={() => navigate('/', { replace: true, preventScrollReset: true })}
    >
      <div className="subtitle">按服务端时间执行 · {data.timeZone} · 模拟模式</div>
      {!draft ? (
        <>
          {!data.tasks.length && (
            <div className="no-tasks">
              <AlarmClock size={40} />
              <h3>暂无定时任务</h3>
              <p>
                {available.length
                  ? '选择遥控器和按键，到点自动发送。'
                  : '请先在首页添加遥控器并学习按键。'}
              </p>
            </div>
          )}
          {data.tasks.map((task) => {
            const remote = available.find((r) => r.buttons.some((b) => b.id === task.buttonId))
            const action = remote
              ? remote.name + ' · ' + remote.buttons.find((b) => b.id === task.buttonId)?.name
              : '请刷新遥控器列表'
            const expired = task.date && !task.enabled && task.date + 'T' + task.time <= data.now
            return (
              <div className="task" key={task.id}>
                <div className="row">
                  <b className={task.enabled ? '' : 'paused'}>{task.time}</b>
                  <span>{describe(task)}</span>
                  {expired ? (
                    <button
                      className="reschedule"
                      disabled={busy || !remote}
                      onClick={() => remote && setDraft(draftFor(remote, data.now, task, true))}
                    >
                      重新安排
                    </button>
                  ) : (
                    <button
                      className="toggle"
                      role="switch"
                      aria-label={action + ' ' + task.time}
                      aria-checked={task.enabled}
                      disabled={busy}
                      onClick={() => change('/' + task.id, 'PATCH', { enabled: !task.enabled })}
                    />
                  )}
                </div>
                <div className="row">
                  <strong>{action}</strong>
                  <button
                    className="icon"
                    aria-label="编辑任务"
                    disabled={busy || !remote}
                    onClick={() => remote && setDraft(draftFor(remote, data.now, task))}
                  >
                    <Pencil size={17} />
                  </button>
                  <button
                    className="icon danger"
                    aria-label="删除任务"
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          '删除定时任务？ ' + describe(task) + ' ' + task.time + ' · ' + action,
                        )
                      )
                        void change('/' + task.id, 'DELETE')
                    }}
                  >
                    <Trash2 size={17} />
                  </button>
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
          <div className="bottom">
            <button
              className="primary"
              disabled={busy || !available.length}
              onClick={() => setDraft(draftFor(available[0], data.now))}
            >
              <Plus size={18} />
              添加定时任务
            </button>
          </div>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <label>
            遥控器
            <select
              value={draft.remoteId}
              onChange={(e) => {
                const target = available.find((r) => r.id === e.target.value)!
                setDraft({ ...draft, remoteId: target.id, buttonId: target.buttons[0].id })
              }}
            >
              {available.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <div className="label">执行按键</div>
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
          <div className="bottom">
            <button type="submit" className="primary" disabled={busy}>
              保存任务
            </button>
          </div>
        </form>
      )}
    </Dialog>
  )
}
