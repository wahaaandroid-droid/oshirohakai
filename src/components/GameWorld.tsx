/**
 * Rapier simulation runs in `src/physics/physics.worker.ts` (Web Worker) so stepping stays off
 * the main thread. Blocks are drawn with Three.js `InstancedMesh` (one draw call per material),
 * which matches the “instanced rigid bodies” pattern without running `@react-three/rapier`
 * stepping on the UI thread (that API is main-thread only).
 */
import { useFrame } from '@react-three/fiber'
import {
  forwardRef,
  Suspense,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react'
import {
  ContactShadows,
  Environment,
  Lightformer,
  Line,
  OrbitControls,
  SoftShadows,
} from '@react-three/drei'
import {
  BoxGeometry,
  CylinderGeometry,
  DirectionalLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three'
import { playExplosion, playStoneImpact, playWoodShatter, resumeAudio } from '../audio/gameAudio'
import { usePhysicsWorker } from '../hooks/usePhysicsWorker'
import { buildPBRTextures } from '../materials/proceduralTextures'
import type { ImpactEvent } from '../physics/messages'
import {
  BALL_INDEX,
  CROWN_INDEX,
  FLOATS_PER_BODY,
  LAUNCH_POINT,
  PLANK_HALF_X,
  STONE_COUNT,
  TNT_COUNT,
  WOOD_COUNT,
} from '../physics/constants'
import { ImpactBursts } from './ImpactBursts'

const _p = new Vector3()
const _q = new Quaternion()
const _s = new Vector3(1, 1, 1)
const _m = new Matrix4()
const _g = new Vector3(0, -9.81, 0)
const _launch = new Vector3(LAUNCH_POINT.x, LAUNCH_POINT.y, LAUNCH_POINT.z)

function sampleParabola(vel: Vector3, maxT = 1.85, dt = 0.06) {
  const pts: Vector3[] = []
  const p = _launch.clone()
  const v = vel.clone()
  for (let t = 0; t < maxT; t += dt) {
    pts.push(p.clone())
    v.addScaledVector(_g, dt)
    p.addScaledVector(v, dt)
    if (p.y < -0.5) break
  }
  return pts
}

export type GameWorldHandle = {
  fire: (vx: number, vy: number, vz: number) => void
}

export type GameWorldProps = {
  interactionMode: 'camera' | 'aim'
  debugPhysics: boolean
  aimVelocity: Vector3 | null
  onCleared: (cleared: boolean) => void
  onBigDestruction: () => void
}

export const GameWorld = forwardRef<GameWorldHandle, GameWorldProps>(function GameWorld(
  { interactionMode, debugPhysics, aimVelocity, onCleared, onBigDestruction },
  ref,
) {
  const stoneRef = useRef<InstancedMesh>(null)
  const woodRef = useRef<InstancedMesh>(null)
  const tntRef = useRef<InstancedMesh>(null)
  const crownRef = useRef<Mesh>(null)
  const ballRef = useRef<Mesh>(null)
  const sunRef = useRef<DirectionalLight>(null)

  const prevCleared = useRef(false)
  const explosionStrengthRef = useRef(0)

  const onPhysicsFrame = useCallback(
    (data: { impacts: ImpactEvent[]; cleared: boolean }) => {
      let big = false
      for (const im of data.impacts) {
        if (im.kind === 'stone_dust') {
          playStoneImpact(im.strength)
          if (
            im.strength > 1.15 &&
            typeof navigator !== 'undefined' &&
            navigator.vibrate
          ) {
            navigator.vibrate(14)
          }
        }
        if (im.kind === 'wood_splinter') playWoodShatter(im.strength)
        if (im.kind === 'explosion') {
          playExplosion(im.strength)
          big = true
          explosionStrengthRef.current = Math.max(explosionStrengthRef.current, im.strength)
        }
      }
      if (big) {
        onBigDestruction()
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          const s = explosionStrengthRef.current
          navigator.vibrate([35, 25, Math.min(80, 25 + s * 8)])
        }
        explosionStrengthRef.current = 0
      }
      if (data.cleared && !prevCleared.current) {
        prevCleared.current = true
        onCleared(true)
      }
    },
    [onBigDestruction, onCleared],
  )

  const physics = usePhysicsWorker(onPhysicsFrame)

  useImperativeHandle(
    ref,
    () => ({
      fire: (vx: number, vy: number, vz: number) => {
        resumeAudio()
        physics.fire(vx, vy, vz)
      },
    }),
    [physics],
  )

  const stoneMat = useMemo(() => {
    const t = buildPBRTextures('stone', 2.4)
    return new MeshStandardMaterial({
      map: t.map,
      normalMap: t.normalMap,
      roughnessMap: t.roughnessMap,
      metalness: 0.05,
      envMapIntensity: 0.85,
    })
  }, [])

  const woodMat = useMemo(() => {
    const t = buildPBRTextures('wood', 1.8)
    return new MeshStandardMaterial({
      map: t.map,
      normalMap: t.normalMap,
      roughnessMap: t.roughnessMap,
      metalness: 0.02,
      envMapIntensity: 0.75,
    })
  }, [])

  const ironMat = useMemo(() => {
    const t = buildPBRTextures('iron', 3)
    return new MeshStandardMaterial({
      map: t.map,
      normalMap: t.normalMap,
      roughnessMap: t.roughnessMap,
      metalness: 0.92,
      roughness: 0.35,
      envMapIntensity: 1.1,
    })
  }, [])

  const tntMat = useMemo(
    () =>
      new MeshStandardMaterial({
        color: '#5c1a1a',
        metalness: 0.15,
        roughness: 0.62,
        envMapIntensity: 0.55,
      }),
    [],
  )

  const crownMat = useMemo(
    () =>
      new MeshStandardMaterial({
        color: '#ffd45c',
        emissive: '#ffcc33',
        emissiveIntensity: 0.35,
        metalness: 0.88,
        roughness: 0.28,
        envMapIntensity: 1.25,
      }),
    [],
  )

  const guidePoints = useMemo(() => (aimVelocity ? sampleParabola(aimVelocity) : []), [aimVelocity])

  useLayoutEffect(() => {
    const l = sunRef.current
    if (!l?.shadow) return
    l.shadow.mapSize.set(1024, 1024)
    l.shadow.radius = 3.5
    l.shadow.bias = -0.00025
    const c = l.shadow.camera
    c.near = 2
    c.far = 48
    c.left = -16
    c.right = 16
    c.top = 16
    c.bottom = -16
    c.updateProjectionMatrix()
  }, [])

  const stoneGeo = useMemo(() => new BoxGeometry(0.5, 0.5, 0.5), [])
  const woodGeo = useMemo(() => new BoxGeometry(PLANK_HALF_X * 2, 0.18, 0.64), [])
  const tntGeo = useMemo(() => new CylinderGeometry(0.22, 0.22, 0.64, 10, 1, false), [])

  useFrame(() => {
    physics.stepIfPossible()
    const arr = physics.transformsRef.current
    if (!arr) return

    const stoneMesh = stoneRef.current
    const woodMesh = woodRef.current
    const tntMesh = tntRef.current
    if (!stoneMesh || !woodMesh || !tntMesh) return

    for (let i = 0; i < STONE_COUNT; i++) {
      const o = i * FLOATS_PER_BODY
      _p.fromArray(arr, o)
      _q.fromArray(arr, o + 3)
      _m.compose(_p, _q, _s)
      stoneMesh.setMatrixAt(i, _m)
    }
    stoneMesh.instanceMatrix.needsUpdate = true

    const woodBroken = physics.woodBrokenRef.current
    for (let i = 0; i < WOOD_COUNT; i++) {
      const o = (STONE_COUNT + i) * FLOATS_PER_BODY
      _p.fromArray(arr, o)
      _q.fromArray(arr, o + 3)
      const sc = woodBroken[i] ? 0 : 1
      _s.set(sc, sc, sc)
      _m.compose(_p, _q, _s)
      woodMesh.setMatrixAt(i, _m)
    }
    _s.set(1, 1, 1)
    woodMesh.instanceMatrix.needsUpdate = true

    const tntAlive = physics.tntAliveRef.current
    for (let i = 0; i < TNT_COUNT; i++) {
      const o = (STONE_COUNT + WOOD_COUNT + i) * FLOATS_PER_BODY
      _p.fromArray(arr, o)
      _q.fromArray(arr, o + 3)
      const sc = tntAlive[i] ? 1 : 0
      _s.set(sc, sc, sc)
      _m.compose(_p, _q, _s)
      tntMesh.setMatrixAt(i, _m)
    }
    _s.set(1, 1, 1)
    tntMesh.instanceMatrix.needsUpdate = true

    const co = CROWN_INDEX * FLOATS_PER_BODY
    if (crownRef.current) {
      _p.fromArray(arr, co)
      _q.fromArray(arr, co + 3)
      crownRef.current.position.copy(_p)
      crownRef.current.quaternion.copy(_q)
      crownRef.current.scale.set(1, 1, 1)
    }

    const bo = BALL_INDEX * FLOATS_PER_BODY
    if (ballRef.current) {
      _p.fromArray(arr, bo)
      _q.fromArray(arr, bo + 3)
      ballRef.current.position.copy(_p)
      ballRef.current.quaternion.copy(_q)
      const active = physics.ballActiveRef.current
      ballRef.current.scale.setScalar(active ? 1 : 0)
    }

    stoneMat.wireframe = debugPhysics
    woodMat.wireframe = debugPhysics
    tntMat.wireframe = debugPhysics
    crownMat.wireframe = debugPhysics
    ironMat.wireframe = debugPhysics
  })

  return (
    <>
      <ImpactBursts queueRef={physics.burstQueueRef} />
      <color attach="background" args={['#0b1020']} />
      <SoftShadows size={9} samples={12} focus={0.35} />
      <hemisphereLight args={['#c8dcff', '#0a0614']} intensity={0.5} />
      <ambientLight intensity={0.2} />
      <directionalLight
        ref={sunRef}
        castShadow
        position={[10, 18, 8]}
        intensity={1.35}
      />
      <Suspense fallback={null}>
        <Environment resolution={256} frames={1} environmentIntensity={0.95}>
          <group rotation={[0, 0.35, 0]}>
            <Lightformer
              form="rect"
              intensity={6}
              position={[0, 6, -9]}
              scale={[22, 1, 1]}
              rotation-x={Math.PI / 2}
            />
            <Lightformer
              form="rect"
              intensity={2.5}
              position={[-8, 3, 4]}
              scale={[6, 4, 1]}
              rotation-y={Math.PI / 2}
            />
            <Lightformer
              form="rect"
              intensity={2}
              position={[8, 2.5, 2]}
              scale={[5, 3, 1]}
              rotation-y={-Math.PI / 2}
            />
          </group>
        </Environment>
      </Suspense>
      <OrbitControls
        makeDefault
        enablePan={false}
        minPolarAngle={0.52}
        maxPolarAngle={Math.PI / 2.04}
        minDistance={3.4}
        maxDistance={22}
        target={[0, 2.85, 0]}
        enabled={interactionMode === 'camera'}
      />

      <mesh receiveShadow rotation-x={-Math.PI / 2} position={[0, -0.02, 0]}>
        <planeGeometry args={[80, 80]} />
        <meshStandardMaterial color="#1a2436" roughness={0.92} metalness={0.05} />
      </mesh>
      <ContactShadows
        position={[0, 0.01, 0]}
        opacity={0.42}
        scale={24}
        blur={2.2}
        far={9}
        color="#000000"
      />

      <instancedMesh
        ref={stoneRef}
        args={[stoneGeo, stoneMat, STONE_COUNT]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={woodRef}
        args={[woodGeo, woodMat, WOOD_COUNT]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={tntRef}
        args={[tntGeo, tntMat, TNT_COUNT]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />

      <mesh ref={crownRef} material={crownMat} castShadow>
        <boxGeometry args={[0.44, 0.24, 0.44]} />
      </mesh>
      <mesh ref={ballRef} material={ironMat} castShadow>
        <sphereGeometry args={[0.22, 14, 14]} />
      </mesh>

      {guidePoints.length > 1 && interactionMode === 'aim' && (
        <Line
          points={guidePoints}
          color="#ffc46b"
          lineWidth={1.8}
          transparent
          opacity={0.88}
          dashed
          dashScale={3}
          gapSize={1}
        />
      )}
    </>
  )
})
