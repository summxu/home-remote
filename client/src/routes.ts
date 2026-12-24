import { index, route, type RouteConfig } from '@react-router/dev/routes'

export default [
  index('Home.tsx'),
  route('devices', 'Devices.tsx'),
  route('remotes/:remoteId', 'RemoteEditor.tsx', [
    route('keys/:buttonId', 'Learning.tsx'),
    route('delete', 'Remove.tsx'),
    route('keys/:buttonId/delete', 'Remove.tsx', { id: 'remove-key' }),
  ]),
  route('schedules/:taskId?/:operation?', 'Schedules.tsx'),
  route('api/:resource/:id?/:operation?', 'api-route.ts'),
] satisfies RouteConfig
