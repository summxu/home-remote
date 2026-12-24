import type { App } from '../../server/app.ts'

declare module 'react-router' {
  interface AppLoadContext {
    app: App
  }
}
