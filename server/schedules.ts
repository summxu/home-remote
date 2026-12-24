import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

import { ApiError } from './learning.ts'

type Rule = { time: string; date: string | null; days: number[] }
type Task = Rule & {
  id: string
  buttonId: string
  enabled: boolean
  nextRun: string | null
  lastStatus: string | null
  lastRun: string | null
  lastResult: string | null
}
type Body = Record<string, unknown>
type Send = (buttonId: string) => Promise<{ device: string }>

const pad = (n: number) => String(n).padStart(2, '0')
function localDay(d: Date) {
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
}
function minute(d: Date) {
  return localDay(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

// Store wall-clock minutes, so a repeated local minute can never trigger twice.
export function nextRun(rule: Rule, now: Date): string | null {
  const current = minute(now)
  if (rule.date) {
    const target = rule.date + 'T' + rule.time
    return target > current ? target : null
  }
  for (let offset = 0; offset <= 7; offset++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12)
    const target = localDay(day) + 'T' + rule.time
    if (target > current && rule.days.includes(day.getDay() || 7)) return target
  }
  return null
}

function validate(body: Body): Rule {
  const { time, date, days } = body ?? {}
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw new ApiError('请选择有效的执行时间')
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const target = date + 'T' + time
    if ((days != null && (!Array.isArray(days) || days.length)) || minute(new Date(target)) !== target)
      throw new ApiError('日期或时间无效')
    return { time, date, days: [] }
  }
  if (
    date != null ||
    !Array.isArray(days) ||
    !days.length ||
    days.length > 7 ||
    days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)
  )
    throw new ApiError('请选择日期或重复星期')
  return { time, date: null, days: [...new Set<number>(days)].sort() }
}

export function schedules(db: DatabaseSync, send: Send) {
  db.exec(`CREATE TABLE IF NOT EXISTS schedules (
    id TEXT PRIMARY KEY, button_id TEXT NOT NULL REFERENCES buttons(id) ON DELETE CASCADE,
    time TEXT NOT NULL, date TEXT, days TEXT NOT NULL, next_run TEXT,
    last_run TEXT, last_result TEXT, last_status TEXT
  );
  CREATE INDEX IF NOT EXISTS schedules_due ON schedules(next_run);`)
  const columns = `id, button_id AS buttonId, time, date, days, next_run AS nextRun,
    last_run AS lastRun, last_result AS lastResult, last_status AS lastStatus`
  function task(row: Record<string, unknown>): Task {
    return { ...row, days: JSON.parse(String(row.days)), enabled: row.nextRun !== null } as Task
  }
  function list() {
    return db
      .prepare(
        `SELECT ${columns}
      FROM schedules ORDER BY next_run IS NULL, next_run, time, rowid`,
      )
      .all()
      .map(task)
  }
  function save(body: Body, id?: string) {
    const rule = validate(body)
    if (
      typeof body.buttonId !== 'string' ||
      !db.prepare('SELECT id FROM buttons WHERE id=?').get(body.buttonId)
    )
      throw new ApiError('请选择已学习的按键')
    if (typeof body.enabled !== 'boolean') throw new ApiError('请选择是否启用')
    const next = body.enabled ? nextRun(rule, new Date()) : null
    if (body.enabled && !next) throw new ApiError('请设置未来的执行时间')
    const args = [body.buttonId, rule.time, rule.date, JSON.stringify(rule.days), next]
    if (id) {
      const result = db
        .prepare(
          `UPDATE schedules SET button_id=?, time=?, date=?, days=?, next_run=?,
        last_run=CASE WHEN button_id=? THEN last_run END,
        last_result=CASE WHEN button_id=? THEN last_result END,
        last_status=CASE WHEN button_id=? THEN last_status END WHERE id=?`,
        )
        .run(...args, body.buttonId, body.buttonId, body.buttonId, id)
      if (!result.changes) throw new ApiError('任务已删除', 404)
    } else {
      id = randomUUID()
      db.prepare('INSERT INTO schedules(button_id,time,date,days,next_run,id) VALUES (?,?,?,?,?,?)').run(
        ...args,
        id,
      )
    }
    return { id }
  }
  function toggle(id: string, enabled: unknown) {
    if (typeof enabled !== 'boolean') throw new ApiError('请选择是否启用')
    const row = db.prepare('SELECT ' + columns + ' FROM schedules WHERE id=?').get(id)
    if (!row) throw new ApiError('任务已删除', 404)
    const next = enabled ? nextRun(task(row), new Date()) : null
    if (enabled && !next) throw new ApiError('此任务已过期，请编辑执行时间')
    db.prepare('UPDATE schedules SET next_run=? WHERE id=?').run(next, id)
    return { id }
  }

  async function runDue(now = new Date()) {
    const current = minute(now)
    const due = db
      .prepare('SELECT ' + columns + ' FROM schedules WHERE next_run <= ? ORDER BY next_run,rowid')
      .all(current)
      .map(task)
    for (const job of due) {
      const missed = job.nextRun !== current
      // Claim before sending. A restart or duplicate worker must not toggle power twice.
      const claim = db
        .prepare(
          `UPDATE schedules SET next_run=?,last_run=?,last_status=?,last_result=?
        WHERE id=? AND next_run=? AND button_id=? AND days=? AND date IS ? AND time=?`,
        )
        .run(
          nextRun(job, now),
          job.nextRun,
          missed ? 'missed' : 'pending',
          missed ? '已错过，未补发' : '等待发送结果',
          job.id,
          job.nextRun,
          job.buttonId,
          JSON.stringify(job.days),
          job.date,
          job.time,
        )
      if (!claim.changes || missed) continue
      let status: string, result: string
      try {
        const { device } = await send(job.buttonId)
        status = 'success'
        result = device + ' 已下发指令'
      } catch (error) {
        status = 'failed'
        result = error instanceof ApiError ? error.message : '发送失败'
      }
      db.prepare(
        'UPDATE schedules SET last_status=?, last_result=? WHERE id=? AND button_id=? AND last_run=?',
      ).run(status, result, job.id, job.buttonId, job.nextRun)
    }
  }
  function snapshot() {
    return {
      now: minute(new Date()),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      tasks: list(),
    }
  }
  function remove(id: string) {
    if (!db.prepare('DELETE FROM schedules WHERE id=?').run(id).changes)
      throw new ApiError('任务已删除', 404)
    return { ok: true }
  }
  return { list, snapshot, save, toggle, remove, runDue }
}
