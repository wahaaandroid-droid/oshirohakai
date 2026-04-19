import { Canvas } from '@react-three/fiber'
import { useCallback, useRef, useState } from 'react'
import { MathUtils, PCFSoftShadowMap, Vector3 } from 'three'
import { GameWorld, type GameWorldHandle } from './components/GameWorld'
import './index.css'

type InteractionMode = 'camera' | 'aim'

export default function App() {
  const worldRef = useRef<GameWorldHandle>(null)
  const [mode, setMode] = useState<InteractionMode>('camera')
  const [debugPhysics, setDebugPhysics] = useState(false)
  const [cleared, setCleared] = useState(false)
  const [aimVelocity, setAimVelocity] = useState<Vector3 | null>(null)

  const dragRef = useRef<{ sx: number; sy: number; active: boolean } | null>(null)

  const updateAimFromDelta = useCallback((clientX: number, clientY: number) => {
    const d = dragRef.current
    if (!d?.active) return
    const dx = clientX - d.sx
    const dy = clientY - d.sy
    const vx = MathUtils.clamp(dx * 0.088, -28, 28)
    const vy = MathUtils.clamp(7.5 + Math.min(16, Math.hypot(dx, dy) * 0.065), 4.5, 24)
    const vz = MathUtils.clamp(-13.5 + dy * 0.095, -30, -5.5)
    setAimVelocity(new Vector3(vx, vy, vz))
  }, [])

  const onAimPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (mode !== 'aim') return
      e.preventDefault()
      e.stopPropagation()
      ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
      dragRef.current = { sx: e.clientX, sy: e.clientY, active: true }
      updateAimFromDelta(e.clientX, e.clientY)
    },
    [mode, updateAimFromDelta],
  )

  const onAimPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (mode !== 'aim' || !dragRef.current?.active) return
      e.preventDefault()
      updateAimFromDelta(e.clientX, e.clientY)
    },
    [mode, updateAimFromDelta],
  )

  const onAimPointerUp = useCallback(
    (e: React.PointerEvent) => {
      if (mode !== 'aim' || !dragRef.current?.active) return
      e.preventDefault()
      dragRef.current.active = false
      const dx = e.clientX - dragRef.current.sx
      const dy = e.clientY - dragRef.current.sy
      if (Math.hypot(dx, dy) > 10) {
        const vx = MathUtils.clamp(dx * 0.088, -28, 28)
        const vy = MathUtils.clamp(7.5 + Math.min(16, Math.hypot(dx, dy) * 0.065), 4.5, 24)
        const vz = MathUtils.clamp(-13.5 + dy * 0.095, -30, -5.5)
        worldRef.current?.fire(vx, vy, vz)
      }
      setAimVelocity(null)
      dragRef.current = null
    },
    [mode],
  )

  const onCleared = useCallback((v: boolean) => {
    if (v) setCleared(true)
  }, [])

  const onBigDestruction = useCallback(() => {
    /* extra game juice hook */
  }, [])

  return (
    <div className="app-root">
      <div className="canvas-wrap">
        <Canvas
          shadows
          camera={{ position: [11.5, 7.2, 15.2], fov: 50, near: 0.12, far: 220 }}
          dpr={[1, Math.min(2, window.devicePixelRatio || 1)]}
          gl={{ antialias: true, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.shadowMap.enabled = true
            gl.shadowMap.type = PCFSoftShadowMap
          }}
        >
          <GameWorld
            ref={worldRef}
            interactionMode={mode}
            debugPhysics={debugPhysics}
            aimVelocity={aimVelocity}
            onCleared={onCleared}
            onBigDestruction={onBigDestruction}
          />
        </Canvas>

        {mode === 'aim' && (
          <div
            className="aim-layer"
            onPointerDown={onAimPointerDown}
            onPointerMove={onAimPointerMove}
            onPointerUp={onAimPointerUp}
            onPointerCancel={onAimPointerUp}
            role="application"
            aria-label="Aim and release to fire"
          />
        )}
      </div>

      <div className="mode-bar" role="tablist" aria-label="Control mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'camera'}
          className={mode === 'camera' ? 'active' : ''}
          onClick={() => {
            setMode('camera')
            setAimVelocity(null)
            dragRef.current = null
          }}
        >
          カメラ
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'aim'}
          className={mode === 'aim' ? 'active' : ''}
          onClick={() => setMode('aim')}
        >
          砲撃
        </button>
      </div>

      <label className="debug-toggle">
        <input
          type="checkbox"
          checked={debugPhysics}
          onChange={(e) => setDebugPhysics(e.target.checked)}
        />
        物理ワイヤー
      </label>

      {cleared && (
        <div className="clear-overlay" role="status">
          <div className="clear-card">CLEAR</div>
        </div>
      )}
    </div>
  )
}
