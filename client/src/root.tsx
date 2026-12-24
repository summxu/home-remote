import { useEffect, type ReactNode } from 'react'
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  useRouteError,
  useRevalidator,
} from 'react-router'
import type { Route } from './+types/root'
import type { Home } from './api'
import './style.css'

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#f5f7fb" />
        <link rel="icon" href="/logo.svg" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  )
}
export function loader({ context }: Route.LoaderArgs): Home {
  return context.app.home()
}

// Mutations use the JSON API, so refresh the shared snapshot on navigation.
export const shouldRevalidate = () => true

export default function Root({ loaderData }: Route.ComponentProps) {
  const { revalidate } = useRevalidator()
  useEffect(() => {
    const refresh = () => void revalidate()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [revalidate])
  return <Outlet context={loaderData} />
}
export function ErrorBoundary() {
  const error = useRouteError()
  return (
    <main className="empty">
      {isRouteErrorResponse(error) && error.status === 404 ? '页面不存在' : '本地服务连接失败'}
      <a className="soft" href="/">
        返回首页
      </a>
    </main>
  )
}
