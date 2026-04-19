import { useThree } from '@react-three/fiber'
import { useCallback, useEffect, useRef, useState } from 'react'
import { TRANSFORM_BUFFER_LENGTH } from '../physics/constants'
import type { ImpactEvent, MainToWorkerMessage, WorkerToMainMessage } from '../physics/messages'

const BUFFER_BYTE_LENGTH = TRANSFORM_BUFFER_LENGTH * Float32Array.BYTES_PER_ELEMENT

export type PhysicsFramePayload = {
  impacts: ImpactEvent[]
  cleared: boolean
  crownY: number
}

export function usePhysicsWorker(onFrame?: (data: PhysicsFramePayload) => void) {
  const { invalidate } = useThree()
  const workerRef = useRef<Worker | null>(null)
  const bufferRef = useRef<ArrayBuffer | null>(null)
  const canSendRef = useRef(false)
  const transformsRef = useRef<Float32Array | null>(null)
  const impactsRef = useRef<ImpactEvent[]>([])
  /** Visual/audio queue (drained each frame by consumers). */
  const burstQueueRef = useRef<ImpactEvent[]>([])
  const woodBrokenRef = useRef<boolean[]>([])
  const tntAliveRef = useRef<boolean[]>([])
  const crownYRef = useRef(99)
  const ballActiveRef = useRef(false)
  const clearedRef = useRef(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const worker = new Worker(new URL('../physics/physics.worker.ts', import.meta.url), {
      type: 'module',
    })
    workerRef.current = worker

    const onMsg = (e: MessageEvent<WorkerToMainMessage>) => {
      const data = e.data
      if (data.type === 'ready') {
        bufferRef.current = new ArrayBuffer(BUFFER_BYTE_LENGTH)
        canSendRef.current = true
        setReady(true)
        return
      }
      if (data.type === 'frame') {
        transformsRef.current = new Float32Array(data.buffer)
        bufferRef.current = data.buffer
        impactsRef.current = data.impacts
        if (data.impacts.length) burstQueueRef.current.push(...data.impacts)
        woodBrokenRef.current = data.woodBroken
        tntAliveRef.current = data.tntAlive
        crownYRef.current = data.crownY
        ballActiveRef.current = data.ballActive
        clearedRef.current = data.cleared
        canSendRef.current = true
        onFrame?.({
          impacts: data.impacts,
          cleared: data.cleared,
          crownY: data.crownY,
        })
        invalidate()
      }
    }
    worker.addEventListener('message', onMsg)
    const init: MainToWorkerMessage = { type: 'init' }
    worker.postMessage(init)

    return () => {
      worker.removeEventListener('message', onMsg)
      worker.terminate()
      workerRef.current = null
      canSendRef.current = false
      bufferRef.current = null
      setReady(false)
    }
  }, [invalidate, onFrame])

  const stepIfPossible = useCallback(() => {
    const w = workerRef.current
    const buf = bufferRef.current
    if (!ready || !w || !buf || !canSendRef.current) return
    canSendRef.current = false
    const msg: MainToWorkerMessage = { type: 'step', buffer: buf }
    w.postMessage(msg, [buf])
    bufferRef.current = null
  }, [ready])

  const fire = useCallback((vx: number, vy: number, vz: number) => {
    workerRef.current?.postMessage({ type: 'fire', vx, vy, vz } satisfies MainToWorkerMessage)
  }, [])

  return {
    ready,
    stepIfPossible,
    fire,
    transformsRef,
    impactsRef,
    burstQueueRef,
    woodBrokenRef,
    tntAliveRef,
    crownYRef,
    ballActiveRef,
    clearedRef,
  }
}
