import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import type { Device } from './providers/infrared.ts'
import type { Binding } from './learning.ts'

const examples: [string, string, number, string][] = [
  ['客厅电视', 'tv', 0, '电源 静音 信号源 菜单 音量+ 音量- 频道+ 频道-'],
  ['卧室空调', 'ac', 1, '电源 模式 风速 扫风 温度+ 温度- 睡眠 定时'],
  ['客厅风扇', 'fan', 0, '电源 风速 摇头 定时 低风 中风 高风 自然风'],
  ['卧室灯光', 'lamp', 1, '电源 亮度+ 亮度- 夜灯 暖光 白光 自然光 阅读'],
  ['书房音响', 'speaker', 2, '电源 蓝牙 音量+ 音量- 上一首 播放 下一首 静音'],
  ['书房投影仪', 'projector', 2, '电源 信号源 首页 返回 音量+ 音量- 菜单 确认'],
]

export function openStore(path: string, devices: Device[], demo: boolean) {
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS remotes (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT NOT NULL,
      sort_order INTEGER NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS buttons (
      id TEXT PRIMARY KEY, remote_id TEXT NOT NULL REFERENCES remotes(id) ON DELETE CASCADE,
      name TEXT NOT NULL, ir_device_id TEXT NOT NULL, signal TEXT NOT NULL,
      sort_order INTEGER NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );`)
  function addRemote(name: string, icon: string) {
    const id = randomUUID()
    db.prepare(
      'INSERT INTO remotes(id,name,icon,sort_order) SELECT ?,?,?,COALESCE(MAX(sort_order),0)+1 FROM remotes',
    ).run(id, name, icon)
    return id
  }
  function addButton(remote: string, name: string, binding: Binding) {
    const id = randomUUID()
    db.prepare(
      `INSERT INTO buttons(id,remote_id,name,ir_device_id,signal,sort_order)
      SELECT ?,?,?,?,?,COALESCE(MAX(sort_order),0)+1 FROM buttons WHERE remote_id=?`,
    ).run(id, remote, name, binding.deviceId, JSON.stringify(binding.signal), remote)
    return id
  }
  if (db.prepare('PRAGMA user_version').get()?.user_version === 0) {
    db.exec('BEGIN')
    if (demo) {
      for (const [title, icon, index, keys] of examples) {
        const id = addRemote(title, icon)
        for (const name of keys.split(' ')) {
          addButton(id, name, {
            deviceId: devices[index % devices.length].id,
            signal: { kind: 'mock', value: title + '/' + name },
          })
        }
      }
    }
    db.exec('PRAGMA user_version = 1; COMMIT')
  }
  function list() {
    const buttons = db.prepare(
      'SELECT id, name, ir_device_id AS deviceId FROM buttons WHERE remote_id=? ORDER BY sort_order',
    )
    return db
      .prepare('SELECT id,name,icon FROM remotes ORDER BY sort_order')
      .all()
      .map((remote) => ({
        id: String(remote.id),
        name: String(remote.name),
        icon: String(remote.icon),
        buttons: buttons.all(remote.id).map(({ id, name, deviceId }) => ({
          id: String(id),
          name: String(name),
          deviceId: String(deviceId),
        })),
      }))
  }
  return { db, addRemote, addButton, list }
}
