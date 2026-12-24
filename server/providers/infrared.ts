export interface Device {
  id: string
  name: string
  deviceId: string
  ip: string
  localKey: string
  version: number
  controlType?: 1 | 2
}

export type Signal = { kind: 'raw'; value: string }

export interface InfraredProvider {
  // Resolve only for a valid capture. On abort, exit learning mode before settling.
  learn(device: Device, abort: AbortSignal): Promise<Signal>
  send(device: Device, signal: Signal): Promise<void>
}
