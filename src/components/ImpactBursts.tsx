/* eslint-disable react-hooks/immutability -- Float32 buffers updated imperatively in useFrame */
/* eslint-disable react-hooks/refs -- geometry buffers allocated once via refs */
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import type { MutableRefObject } from 'react'
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Points,
  PointsMaterial,
  Vector3,
} from 'three'
import type { ImpactEvent } from '../physics/messages'

type Burst = {
  id: number
  kind: ImpactEvent['kind']
  center: Vector3
  strength: number
  birth: number
}

const LIFETIME = 0.55

export function ImpactBursts({ queueRef }: { queueRef: MutableRefObject<ImpactEvent[]> }) {
  const burstsRef = useRef<Burst[]>([])
  const nextId = useRef(0)
  const pointsRef = useRef<Points>(null)
  const maxPts = 900
  const positionsRef = useRef<Float32Array | null>(null)
  const colorsRef = useRef<Float32Array | null>(null)

  const geom = useMemo(() => {
    const positions = new Float32Array(maxPts * 3)
    const colors = new Float32Array(maxPts * 3)
    positionsRef.current = positions
    colorsRef.current = colors
    const g = new BufferGeometry()
    const pa = new BufferAttribute(positions, 3)
    pa.setUsage(DynamicDrawUsage)
    const ca = new BufferAttribute(colors, 3)
    ca.setUsage(DynamicDrawUsage)
    g.setAttribute('position', pa)
    g.setAttribute('color', ca)
    g.setDrawRange(0, 0)
    return g
  }, [])

  useFrame((state) => {
    const positions = positionsRef.current
    const colors = colorsRef.current
    if (!positions || !colors) return
    const incoming =
      queueRef.current.length > 0 ? queueRef.current.splice(0, queueRef.current.length) : []
    if (incoming.length) {
      for (const ev of incoming) {
        burstsRef.current.push({
          id: nextId.current++,
          kind: ev.kind,
          center: new Vector3(ev.x, ev.y, ev.z),
          strength: ev.strength,
          birth: state.clock.elapsedTime,
        })
      }
    }

    const t = state.clock.elapsedTime
    let pIndex = 0
    burstsRef.current = burstsRef.current.filter((b) => t - b.birth < LIFETIME)

    const colDust = new Color('#b9a89a')
    const colWood = new Color('#c49a6c')
    const colExp = new Color('#ff9a3c')

    for (const b of burstsRef.current) {
      const age = (t - b.birth) / LIFETIME
      const fade = 1 - age
      const n =
        b.kind === 'explosion'
          ? 48
          : b.kind === 'wood_splinter'
            ? 28
            : 22
      const c = b.kind === 'explosion' ? colExp : b.kind === 'wood_splinter' ? colWood : colDust
      const spread = b.kind === 'explosion' ? 2.4 * b.strength : 0.65 + b.strength * 0.35
      for (let i = 0; i < n && pIndex < maxPts; i++) {
        const rx = (Math.random() - 0.5) * spread * 2
        const ry = Math.random() * spread * (b.kind === 'explosion' ? 1.6 : 0.9)
        const rz = (Math.random() - 0.5) * spread * 2
        positions[pIndex * 3 + 0] = b.center.x + rx * age
        positions[pIndex * 3 + 1] = b.center.y + ry * age + (b.kind === 'explosion' ? age * 1.2 : 0)
        positions[pIndex * 3 + 2] = b.center.z + rz * age
        colors[pIndex * 3 + 0] = c.r * fade
        colors[pIndex * 3 + 1] = c.g * fade
        colors[pIndex * 3 + 2] = c.b * fade
        pIndex++
      }
    }

    const posAttr = geom.attributes.position as BufferAttribute
    const colAttr = geom.attributes.color as BufferAttribute
    posAttr.needsUpdate = true
    colAttr.needsUpdate = true
    geom.setDrawRange(0, pIndex)
    geom.computeBoundingSphere()
    pointsRef.current?.geometry.setDrawRange(0, pIndex)
  })

  const mat = useMemo(
    () =>
      new PointsMaterial({
        size: 0.09,
        vertexColors: true,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        blending: AdditiveBlending,
        sizeAttenuation: true,
      }),
    [],
  )

  return <points ref={pointsRef} geometry={geom} material={mat} frustumCulled={false} />
}
