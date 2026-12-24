import type { ReactNode } from 'react'
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  useRouteError,
} from 'react-router'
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
export default function Root() {
  return <Outlet />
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
