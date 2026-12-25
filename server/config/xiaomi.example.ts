import type { VacuumConfig } from '../providers/MiotVacuum.ts'

// 复制为 xiaomi.local.ts 后填写，仅在服务端使用。
export const vacuum: VacuumConfig = {
  model: 'ijai.vacuum.v14',
  name: '米家扫地机器人',
  ip: '', // 机器人在局域网的 IPv4 地址，建议在路由器中固定
  token: '', // 设备的 miIO Token，32 个十六进制字符
}
