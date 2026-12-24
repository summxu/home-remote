import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowLeft, Trash2 } from 'lucide-react'
import { api } from './api'

export function errorMessage(error: unknown) {
  return error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)
    ? error.message
    : '连接失败，请检查本地服务'
}

export async function send(path: string, name: string) {
  try {
    await api(path, 'POST')
    return '已模拟发送「' + name + '」'
  } catch (error) {
    return errorMessage(error)
  }
}

export function Page({
  title,
  back = '/',
  children,
}: {
  title: string
  back?: string
  children: ReactNode
}) {
  return (
    <main className="page">
      <div className="page-title">
        <Link className="icon" to={back} replace aria-label="返回">
          <ArrowLeft size={22} />
        </Link>
        <h1>{title}</h1>
      </div>
      <div className="panel">{children}</div>
    </main>
  )
}

export function DeletePage({
  title,
  back,
  path,
  done = back,
  children,
}: {
  title: string
  back: string
  path: string
  done?: string
  children: ReactNode
}) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function remove() {
    setBusy(true)
    try {
      await api(path, 'DELETE')
      await navigate(done, { replace: true })
    } catch (error) {
      setError(errorMessage(error))
      setBusy(false)
    }
  }
  return (
    <Page title={title} back={back}>
      <p className="warning">{children}</p>
      {error && <p role="alert">{error}</p>}
      <div className="bottom">
        <Link className="soft" to={back} replace>
          取消
        </Link>
        <button className="primary destructive" disabled={busy} onClick={remove}>
          <Trash2 size={17} />
          确认删除
        </button>
      </div>
    </Page>
  )
}
