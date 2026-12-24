import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import type { Binding } from './learning.ts'

export function openStore(path: string) {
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
