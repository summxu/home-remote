export type Receiver = { id: string; name: string }
export type Key = { id: string; name: string; deviceId: string }
export type Remote = { id: string; name: string; icon: string; buttons: Key[] }
export type Home = { remotes: Remote[]; devices: Receiver[]; vacuum: { configured: boolean; name: string } }
export type Learning = {
  id: string
  phase: 'waiting' | 'success' | 'failed' | 'timeout' | 'cancelled'
  remaining: number
  offline: string[]
  winner?: string
}

export async function api<T = { id: string }>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api/' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.message || '操作失败')
  return data
}
