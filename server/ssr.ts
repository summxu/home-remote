import { createServer, type RequestListener } from 'node:http'
import { once } from 'node:events'
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { resolve, extname, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequestListener } from '@react-router/node'
import type { App } from './app.ts'
import type { ServerBuild } from 'react-router'

const types: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}

async function production(app: App): Promise<RequestListener> {
  const entry = resolve('dist/server/index.js')
  if (!existsSync(entry)) throw new Error('请先运行 npm run build')
  const build: ServerBuild = await import(pathToFileURL(entry).href)
  const render = createRequestListener({ build, mode: 'production', getLoadContext: () => ({ app }) })
  const root = resolve('dist/client')
  const files = new Map<string, string>()
  for (const item of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!item.isFile() || !types[extname(item.name)]) continue
    const path = resolve(item.parentPath, item.name)
    files.set('/' + relative(root, path).split(sep).join('/'), path)
  }
  return (req, res) => {
    const path = files.get(req.url?.split('?')[0] ?? '')
    if (path && (req.method === 'GET' || req.method === 'HEAD')) {
      res.setHeader('Content-Type', types[extname(path)])
      if (req.method === 'HEAD') return res.end()
      createReadStream(path)
        .on('error', () => res.destroy())
        .pipe(res)
      return
    }
    res.setHeader('Cache-Control', 'no-store')
    render(req, res)
  }
}

export async function serve(
  app: App,
  { host, port, dev = false }: { host: string; port: number; dev?: boolean },
) {
  const server = createServer()
  let vite: import('vite').ViteDevServer | undefined
  if (dev) {
    const { createServer: createVite } = await import('vite')
    const middleware = await createVite({
      server: { middlewareMode: true, hmr: { server } },
      appType: 'custom',
    })
    vite = middleware
    const render = createRequestListener({
      build: () => middleware.ssrLoadModule('virtual:react-router/server-build') as Promise<ServerBuild>,
      getLoadContext: () => ({ app }),
      mode: 'development',
    })
    server.on('request', (req, res) => middleware.middlewares(req, res, () => render(req, res)))
  } else server.on('request', await production(app))
  server.listen(port, host)
  await once(server, 'listening')
  app.start()
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('无法获取端口')
  return {
    port: address.port,
    async close() {
      const closed = once(server, 'close')
      server.close()
      app.learning.active?.finish('cancelled')
      await vite?.close()
      await closed
      await app.close()
    },
  }
}
