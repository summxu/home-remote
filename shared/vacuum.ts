export const cleaning = {
  start: '开始清扫',
  pause: '暂停清扫',
  dock: '返回充电座',
}
export const suction = {
  quiet: '安静',
  standard: '标准',
  medium: '中档',
  turbo: '强力',
}
export const movement = {
  forward: '前进',
  left: '左转',
  right: '右转',
  back: '后退',
  stop: '停止移动',
}
export type ScheduledAction = keyof typeof cleaning | keyof typeof suction
export type VacuumAction = ScheduledAction | keyof typeof movement

export function canSchedule(action: unknown): action is ScheduledAction {
  return typeof action === 'string' && (Object.hasOwn(cleaning, action) || Object.hasOwn(suction, action))
}

export function isVacuumAction(action: unknown): action is VacuumAction {
  return canSchedule(action) || (typeof action === 'string' && Object.hasOwn(movement, action))
}
