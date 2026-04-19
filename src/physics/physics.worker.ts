/// <reference lib="webworker" />

import * as RAPIER from '@dimforge/rapier3d-compat'
import {
  BODY_COUNT,
  CLEAR_HEIGHT_Y,
  FLOATS_PER_BODY,
  LAUNCH_POINT,
  PLANK_HALF_X,
  STONE_COUNT,
  STONE_GRID_X,
  STONE_GRID_Z,
  STONE_HALF,
  STONE_LAYERS,
  STEP,
  TNT_COUNT,
  TRANSFORM_BUFFER_LENGTH,
  WOOD_COUNT,
} from './constants'
import type { ImpactEvent, MainToWorkerMessage, WorkerToMainMessage } from './messages'

let world: RAPIER.World | null = null
let eventQueue: RAPIER.EventQueue | null = null
const bodies: RAPIER.RigidBody[] = []
const colliderMeta = new Map<
  number,
  { role: 'stone' | 'wood' | 'tnt' | 'crown' | 'ball' | 'ground'; index: number }
>()

const woodBroken: boolean[] = Array.from({ length: WOOD_COUNT }, () => false)
const tntAlive: boolean[] = Array.from({ length: TNT_COUNT }, () => true)

let crownBody: RAPIER.RigidBody | null = null
let ballBody: RAPIER.RigidBody | null = null
const tntBodies: RAPIER.RigidBody[] = []
const tntColliders: RAPIER.Collider[] = []

let cleared = false
let ballActive = false
/** Simulation steps since world build (avoids false CLEAR before Rapier syncs poses). */
let simStepCount = 0
/** Crown must have been above this Y at least once before floor-clear is allowed. */
let crownWasElevated = false

const impactsScratch: ImpactEvent[] = []

function relLinvel(a: RAPIER.RigidBody, b: RAPIER.RigidBody) {
  const va = a.linvel()
  const vb = b.linvel()
  return { x: va.x - vb.x, y: va.y - vb.y, z: va.z - vb.z }
}

function relSpeed(a: RAPIER.RigidBody, b: RAPIER.RigidBody) {
  const v = relLinvel(a, b)
  return Math.hypot(v.x, v.y, v.z)
}

function mid(a: RAPIER.RigidBody, b: RAPIER.RigidBody) {
  const ta = a.translation()
  const tb = b.translation()
  return { x: (ta.x + tb.x) * 0.5, y: (ta.y + tb.y) * 0.5, z: (ta.z + tb.z) * 0.5 }
}

function explodeAt(
  cx: number,
  cy: number,
  cz: number,
  power: number,
  exclude?: RAPIER.RigidBody,
) {
  if (!world) return
  for (const body of bodies) {
    if (body === exclude) continue
    const t = body.translation()
    const dx = t.x - cx
    const dy = t.y - cy
    const dz = t.z - cz
    const dist = Math.hypot(dx, dy, dz)
    if (dist < 0.05 || dist > 9) continue
    const scale = (power * (1 - dist / 9)) / (dist + 0.15)
    const ix = dx * scale
    const iy = dy * scale + power * 0.08
    const iz = dz * scale
    body.applyImpulse(new RAPIER.Vector3(ix, iy, iz), true)
  }

  for (let i = 0; i < TNT_COUNT; i++) {
    if (!tntAlive[i]) continue
    const tb = tntBodies[i]
    const tt = tb.translation()
    const d = Math.hypot(tt.x - cx, tt.y - cy, tt.z - cz)
    if (d < 2.1 && d > 0.01) {
      detonateTnt(i)
    }
  }

  impactsScratch.push({
    kind: 'explosion',
    x: cx,
    y: cy,
    z: cz,
    strength: power,
  })
}

function detonateTnt(index: number) {
  if (!tntAlive[index]) return
  tntAlive[index] = false
  const body = tntBodies[index]
  const t = body.translation()
  const c = tntColliders[index]
  c.setEnabled(false)
  body.setLinvel({ x: 0, y: 0, z: 0 }, false)
  body.setAngvel({ x: 0, y: 0, z: 0 }, false)
  explodeAt(t.x, t.y, t.z, 85, body)
}

function breakWood(index: number, speed: number) {
  if (woodBroken[index]) return
  woodBroken[index] = true
  const bi = STONE_COUNT + index
  const body = bodies[bi]
  const t = body.translation()
  impactsScratch.push({
    kind: 'wood_splinter',
    x: t.x,
    y: t.y,
    z: t.z,
    strength: Math.min(2.5, speed / 6),
  })
  body.collider(0).setEnabled(false)
  body.applyImpulse(
    new RAPIER.Vector3((Math.random() - 0.5) * 6, Math.random() * 5, (Math.random() - 0.5) * 6),
    true,
  )
}

function buildWorld() {
  colliderMeta.clear()
  bodies.length = 0
  tntBodies.length = 0
  tntColliders.length = 0
  for (let i = 0; i < WOOD_COUNT; i++) woodBroken[i] = false
  for (let i = 0; i < TNT_COUNT; i++) tntAlive[i] = true
  cleared = false
  ballActive = false
  simStepCount = 0
  crownWasElevated = false

  const gravity = { x: 0, y: -9.81, z: 0 }
  world = new RAPIER.World(gravity)
  world.integrationParameters.dt = 1 / 60
  world.integrationParameters.numSolverIterations = 7
  eventQueue = new RAPIER.EventQueue(false)

  const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.6, 0))
  const groundCol = world.createCollider(
    RAPIER.ColliderDesc.cuboid(28, 0.5, 28)
      .setFriction(1.1)
      .setRestitution(0.02),
    groundBody,
  )
  colliderMeta.set(groundCol.handle, { role: 'ground', index: -1 })

  let stoneIndex = 0
  for (let layer = 0; layer < STONE_LAYERS; layer++) {
    for (let ix = 0; ix < STONE_GRID_X; ix++) {
      for (let iz = 0; iz < STONE_GRID_Z; iz++) {
        const x = (ix - (STONE_GRID_X - 1) / 2) * STEP
        const z = (iz - (STONE_GRID_Z - 1) / 2) * STEP
        const y = STONE_HALF + 0.02 + layer * STEP
        const rb = world.createRigidBody(
          RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(x, y, z)
            .setCanSleep(true)
            .setCcdEnabled(false),
        )
        const co = world.createCollider(
          RAPIER.ColliderDesc.cuboid(STONE_HALF, STONE_HALF, STONE_HALF)
            .setDensity(2.6)
            .setFriction(0.85)
            .setRestitution(0.04)
            .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
          rb,
        )
        colliderMeta.set(co.handle, { role: 'stone', index: stoneIndex })
        bodies.push(rb)
        stoneIndex++
      }
    }
  }

  const woodLayers = [2, 4, 6, 8]
  const woodAngles = [0, Math.PI * 0.5]
  let wi = 0
  for (const layer of woodLayers) {
    for (const ang of woodAngles) {
      if (wi >= WOOD_COUNT) break
      const y = STONE_HALF + 0.02 + layer * STEP + 0.15
      const rb = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(0, y, 0)
          .setRotation({ x: 0, y: Math.sin(ang * 0.5), z: 0, w: Math.cos(ang * 0.5) })
          .setCanSleep(true),
      )
      const co = world.createCollider(
        RAPIER.ColliderDesc.cuboid(PLANK_HALF_X, 0.09, 0.32)
          .setDensity(0.55)
          .setFriction(0.75)
          .setRestitution(0.12)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
        rb,
      )
      colliderMeta.set(co.handle, { role: 'wood', index: wi })
      bodies.push(rb)
      wi++
    }
  }

  const tntPositions: [number, number, number][] = [
    [-1.1, STONE_HALF + 0.02, -1.1],
    [1.1, STONE_HALF + 0.02, -1.1],
    [-1.1, STONE_HALF + 0.02, 1.1],
    [1.1, STONE_HALF + 0.02, 1.1],
  ]
  for (let i = 0; i < TNT_COUNT; i++) {
    const [tx, ty, tz] = tntPositions[i]!
    const rb = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(tx, ty, tz).setCanSleep(true),
    )
    const co = world.createCollider(
      RAPIER.ColliderDesc.cylinder(0.32, 0.22)
        .setDensity(1.2)
        .setFriction(0.7)
        .setRestitution(0.05)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      rb,
    )
    colliderMeta.set(co.handle, { role: 'tnt', index: i })
    bodies.push(rb)
    tntBodies.push(rb)
    tntColliders.push(co)
  }

  const topY = STONE_HALF + 0.02 + (STONE_LAYERS - 1) * STEP + 0.35
  crownBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, topY + 0.2, 0)
      .setCanSleep(false)
      .setCcdEnabled(true),
  )
  const crownCol = world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.22, 0.12, 0.22)
      .setDensity(4.5)
      .setFriction(0.4)
      .setRestitution(0.15)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
    crownBody,
  )
  colliderMeta.set(crownCol.handle, { role: 'crown', index: 0 })
  bodies.push(crownBody)

  ballBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(LAUNCH_POINT.x + 400, LAUNCH_POINT.y, LAUNCH_POINT.z)
      .setCanSleep(true)
      .setCcdEnabled(true),
  )
  const ballCol = world.createCollider(
    RAPIER.ColliderDesc.ball(0.22)
      .setDensity(12)
      .setFriction(0.45)
      .setRestitution(0.18)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
    ballBody,
  )
  colliderMeta.set(ballCol.handle, { role: 'ball', index: 0 })
  bodies.push(ballBody)

  if (bodies.length !== BODY_COUNT) {
    console.error('[physics.worker] body count mismatch', bodies.length, BODY_COUNT)
  }
}

function writeTransforms(floats: Float32Array) {
  for (let i = 0; i < bodies.length; i++) {
    const body = bodies[i]!
    const t = body.translation()
    const r = body.rotation()
    const o = i * FLOATS_PER_BODY
    floats[o + 0] = t.x
    floats[o + 1] = t.y
    floats[o + 2] = t.z
    floats[o + 3] = r.x
    floats[o + 4] = r.y
    floats[o + 5] = r.z
    floats[o + 6] = r.w
  }
}

function processCollisions() {
  if (!world || !eventQueue) return
  impactsScratch.length = 0
  eventQueue.drainCollisionEvents((h1, h2, started) => {
    if (!started) return
    const c1 = world!.getCollider(h1)
    const c2 = world!.getCollider(h2)
    const b1 = c1.parent()
    const b2 = c2.parent()
    if (!b1 || !b2) return
    const m1 = colliderMeta.get(h1)
    const m2 = colliderMeta.get(h2)
    if (!m1 || !m2) return
    if (m1.role === 'wood' && m2.role === 'wood') return
    const speed = relSpeed(b1, b2)
    const p = mid(b1, b2)

    const hasBall = m1.role === 'ball' || m2.role === 'ball'
    const hasTnt = m1.role === 'tnt' || m2.role === 'tnt'
    const hasWood = m1.role === 'wood' || m2.role === 'wood'
    const hasStone = m1.role === 'stone' || m2.role === 'stone'

    // TNT は鉄球が当たったときのみ起爆（石の接触で speed が跳ねると誤爆するため）
    if (hasTnt && hasBall) {
      const idx = m1.role === 'tnt' ? m1.index : m2.index
      if (tntAlive[idx]) detonateTnt(idx)
    }

    if (hasWood && speed > 5) {
      const woodMeta = m1.role === 'wood' ? m1 : m2.role === 'wood' ? m2 : null
      if (woodMeta) {
        const widx = woodMeta.index
        const other = m1.role === 'wood' ? m2 : m1
        if (
          !woodBroken[widx] &&
          other.role !== 'ground' &&
          (other.role === 'ball' || other.role === 'stone' || speed > 9)
        ) {
          breakWood(widx, speed)
        }
      }
    }

    if (hasStone && speed > 7 && (hasBall || speed > 14)) {
      impactsScratch.push({
        kind: 'stone_dust',
        x: p.x,
        y: p.y,
        z: p.z,
        strength: Math.min(2.2, speed / 10),
      })
    }
  })
}

function stepPhysics(floats: Float32Array) {
  if (!world || !eventQueue) return
  world.step(eventQueue)
  processCollisions()

  simStepCount++
  if (crownBody) {
    const cy = crownBody.translation().y
    if (cy > 1.35) crownWasElevated = true
    const minStepsBeforeClear = 48
    if (
      !cleared &&
      crownWasElevated &&
      simStepCount >= minStepsBeforeClear &&
      cy < CLEAR_HEIGHT_Y
    ) {
      cleared = true
    }
  }

  writeTransforms(floats)
}

self.onmessage = (ev: MessageEvent<MainToWorkerMessage>) => {
  const data = ev.data
  if (data.type === 'init') {
    void RAPIER.init()
      .then(() => {
        buildWorld()
        const msg: WorkerToMainMessage = { type: 'ready' }
        self.postMessage(msg)
      })
      .catch((e) => console.error(e))
    return
  }

  if (data.type === 'setDebug') {
    return
  }

  if (data.type === 'fire' && world && ballBody) {
    ballActive = true
    ballBody.setTranslation(
      { x: LAUNCH_POINT.x, y: LAUNCH_POINT.y, z: LAUNCH_POINT.z },
      true,
    )
    ballBody.setLinvel({ x: data.vx, y: data.vy, z: data.vz }, true)
    ballBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
    return
  }

  if (data.type === 'step' && world && eventQueue) {
    const floats = new Float32Array(data.buffer)
    if (floats.length !== TRANSFORM_BUFFER_LENGTH) {
      console.warn('transform buffer size mismatch', floats.length)
    }
    stepPhysics(floats)
    const crownY = crownBody ? crownBody.translation().y : 99
    const msg: WorkerToMainMessage = {
      type: 'frame',
      buffer: floats.buffer,
      impacts: impactsScratch.slice(),
      woodBroken: woodBroken.slice(),
      tntAlive: tntAlive.slice(),
      crownY,
      ballActive,
      cleared,
    }
    self.postMessage(msg, [floats.buffer])
  }
}

export {}
