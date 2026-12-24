import { defineConfig } from 'vite'
import { reactRouter } from '@react-router/dev/vite'

export default defineConfig({
  publicDir: 'client/public',
  plugins: [reactRouter()],
  optimizeDeps: { include: ['react-dom/client', 'react-router/dom'] },
  server: {
    host: '127.0.0.1',
    fs: {
      deny: ['.env', '.env.*', '**/.git/**', '**/server/**', '**/data/**', '**/*.db*', '**/*.{crt,pem}'],
    },
  },
})
