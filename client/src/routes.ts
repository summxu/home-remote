import { route, type RouteConfig } from '@react-router/dev/routes'

export default [
  route('/', 'Home.tsx', [route('schedules', 'Schedules.tsx')]),
  route('api/:resource/:id?/:operation?', 'api-route.ts'),
] satisfies RouteConfig
