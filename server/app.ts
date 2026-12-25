import { schedules } from './schedules.ts'
import { openStore } from './database.ts'
import { ApiError, LearningService } from './learning.ts'
import type { Device, InfraredProvider } from './providers/infrared.ts'
import type { MiotVacuum } from './providers/MiotVacuum.ts'
import { isVacuumAction } from '../shared/vacuum.ts'

type Body = Record<string, unknown>
function field(value: unknown, max = 32) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw new ApiError('请填写有效的名称或参数')
  return value.trim()
}
function check(found: unknown) {
  if (!found) throw new ApiError('记录不存在，请刷新页面', 404)
  return { ok: true }
}
function remoteFields(body: Body) {
  const icon = field(body?.icon)
  if (
    ![
      'tv',
      'ac',
      'fan',
      'lamp',
      'speaker',
      'projector',
      'remote',
      'heater',
      'curtain',
      'radio',
    ].includes(icon)
  )
    throw new ApiError('请选择设备图标')
  return { name: field(body.name, 24), icon }
}

export function createApp(
  devices: Device[],
  provider: InfraredProvider,
  path: string,
  timeout = 30000,
  vacuum?: MiotVacuum,
) {
  if (
    devices.some((d) => !d.id || !d.name) ||
    new Set(devices.map((d) => d.id)).size !== devices.length
  )
    throw new Error('请填写设备名称并使用唯一的内部 ID')

  const store = openStore(path)
  const { db } = store
  const learning = new LearningService(devices, provider, timeout)
  const tasks = schedules(db, sendButton, vacuum)
  let timer: NodeJS.Timeout | undefined
  let pending: Promise<void> | undefined

  function tick() {
    if (!pending)
      pending = tasks
        .runDue()
        .catch((error) => console.error('定时任务检查失败', error))
        .finally(() => {
          pending = undefined
        })
  }
  function start() {
    if (timer) return
    tick()
    timer = setInterval(tick, 1000)
    timer.unref()
  }
  async function close() {
    clearInterval(timer)
    learning.active?.finish('cancelled')
    await pending
    if (db.isOpen) db.close()
  }
  function home() {
    return {
      devices: devices.map(({ id, name }) => ({ id, name })),
      vacuum: { configured: !!vacuum, name: vacuum?.name ?? '米家扫地机器人' },
      remotes: store.list(),
    }
  }
  async function sendButton(id: string) {
    const row = db.prepare('SELECT ir_device_id,signal FROM buttons WHERE id=?').get(id)
    if (!row) throw new ApiError('按键已删除', 404)
    return learning.send({ deviceId: String(row.ir_device_id), signal: JSON.parse(String(row.signal)) })
  }
  function saveRemote(body: Body, id?: string) {
    const { name, icon } = remoteFields(body)
    if (!id) return { id: store.addRemote(name, icon) }
    return check(db.prepare('UPDATE remotes SET name=?,icon=? WHERE id=?').run(name, icon, id).changes)
  }
  function saveButton(body: Body, id?: string) {
    const name = field(body.name, 12)
    if (id && body.sessionId === undefined)
      return check(db.prepare('UPDATE buttons SET name=? WHERE id=?').run(name, id).changes)
    const session = field(body.sessionId, 64)
    const binding = learning.result(session)
    if (id) {
      check(
        db
          .prepare('UPDATE buttons SET name=?,ir_device_id=?,signal=? WHERE id=?')
          .run(name, binding.deviceId, JSON.stringify(binding.signal), id).changes,
      )
      learning.sessions.delete(session)
      return { ok: true }
    }
    const remote = field(body.remoteId, 64)
    check(db.prepare('SELECT id FROM remotes WHERE id=?').get(remote))
    const created = store.addButton(remote, name, binding)
    learning.sessions.delete(session)
    return { id: created }
  }
  function stop(id: string) {
    learning.get(id).finish('cancelled')
    learning.sessions.delete(id)
    return { ok: true }
  }
  return {
    start,
    close,
    home,
    tasks,
    learning,
    sendButton,
    async controlVacuum(action: unknown) {
      if (!isVacuumAction(action)) throw new ApiError('机器人操作无效')
      if (!vacuum) throw new ApiError('机器人尚未配置', 503)
      await vacuum.execute(action)
      return { ok: true }
    },
    async readSuction() {
      if (!vacuum) throw new ApiError('机器人尚未配置', 503)
      return { level: await vacuum.readSuction() }
    },
    saveRemote,
    saveButton,
    stop,
    removeRemote: (id: string) => check(db.prepare('DELETE FROM remotes WHERE id=?').run(id).changes),
    removeButton: (id: string) => check(db.prepare('DELETE FROM buttons WHERE id=?').run(id).changes),
  }
}
export type App = ReturnType<typeof createApp>
