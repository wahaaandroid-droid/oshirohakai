export type WorkerToMainMessage =
  | { type: 'ready' }
  | {
      type: 'frame'
      buffer: ArrayBuffer
      impacts: ImpactEvent[]
      woodBroken: boolean[]
      tntAlive: boolean[]
      crownY: number
      ballActive: boolean
      cleared: boolean
    }

export type ImpactEvent =
  | { kind: 'stone_dust'; x: number; y: number; z: number; strength: number }
  | { kind: 'wood_splinter'; x: number; y: number; z: number; strength: number }
  | { kind: 'explosion'; x: number; y: number; z: number; strength: number }

export type MainToWorkerMessage =
  | { type: 'init' }
  | { type: 'step'; buffer: ArrayBuffer }
  | { type: 'fire'; vx: number; vy: number; vz: number }
  | { type: 'setDebug'; debug: boolean }
