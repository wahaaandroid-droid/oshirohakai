import {
  CanvasTexture,
  LinearFilter,
  LinearSRGBColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from 'three'

function makeCanvas(size: number) {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  return c
}

function hash2(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}

function fbm(x: number, y: number) {
  let v = 0
  let a = 0.5
  let f = 1
  for (let i = 0; i < 5; i++) {
    v += a * hash2(x * f, y * f)
    f *= 2
    a *= 0.5
  }
  return v
}

function heightAt(kind: 'stone' | 'wood' | 'iron', x: number, y: number) {
  if (kind === 'stone') {
    return fbm(x * 3.2, y * 3.2) * 0.45 + fbm(x * 9, y * 9) * 0.2
  }
  if (kind === 'wood') {
    const grain = Math.sin(y * 40 + fbm(x * 2, y * 2) * 3) * 0.08
    return fbm(x * 6, y * 1.5) * 0.25 + grain
  }
  const plate = fbm(x * 5, y * 5)
  const streaks = Math.sin((x + y) * 18 + plate * 4) * 0.06
  return plate * 0.2 + streaks
}

function configureTexture(tex: Texture, repeat: number, colorSpace: typeof LinearSRGBColorSpace | typeof SRGBColorSpace) {
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.repeat.set(repeat, repeat)
  tex.anisotropy = 4
  tex.minFilter = LinearFilter
  tex.magFilter = LinearFilter
  tex.colorSpace = colorSpace
}

export function buildPBRTextures(kind: 'stone' | 'wood' | 'iron', repeat = 2.2) {
  const size = 160
  const canvas = makeCanvas(size)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d context unavailable')

  const mapData = ctx.createImageData(size, size)
  const nData = ctx.createImageData(size, size)
  const rData = ctx.createImageData(size, size)

  const baseColor =
    kind === 'stone'
      ? [0.62, 0.6, 0.58]
      : kind === 'wood'
        ? [0.55, 0.36, 0.2]
        : [0.42, 0.44, 0.48]

  const eps = 1 / size
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const u = px / size
      const v = py / size
      const hL = heightAt(kind, u - eps, v)
      const hR = heightAt(kind, u + eps, v)
      const hD = heightAt(kind, u, v - eps)
      const hU = heightAt(kind, u, v + eps)
      const h = heightAt(kind, u, v)

      let nx = hL - hR
      let ny = hD - hU
      let nz = 0.35
      const invLen = 1 / Math.hypot(nx, ny, nz)
      nx *= invLen
      ny *= invLen
      nz *= invLen

      const variation = (h - 0.5) * (kind === 'iron' ? 0.12 : 0.22)
      const r = Math.min(255, Math.max(0, (baseColor[0]! + variation) * 255))
      const g = Math.min(255, Math.max(0, (baseColor[1]! + variation * 0.9) * 255))
      const b = Math.min(255, Math.max(0, (baseColor[2]! + variation * 0.85) * 255))
      const i = (py * size + px) * 4
      mapData.data[i] = r
      mapData.data[i + 1] = g
      mapData.data[i + 2] = b
      mapData.data[i + 3] = 255

      nData.data[i] = Math.floor(nx * 127.5 + 127.5)
      nData.data[i + 1] = Math.floor(ny * 127.5 + 127.5)
      nData.data[i + 2] = Math.floor(nz * 127.5 + 127.5)
      nData.data[i + 3] = 255

      const rough =
        kind === 'stone'
          ? 0.55 + h * 0.35
          : kind === 'wood'
            ? 0.65 + Math.abs(h - 0.5) * 0.4
            : 0.28 + Math.abs(h - 0.5) * 0.25
      const rv = Math.min(255, Math.max(0, rough * 255))
      rData.data[i] = rv
      rData.data[i + 1] = rv
      rData.data[i + 2] = rv
      rData.data[i + 3] = 255
    }
  }

  ctx.putImageData(mapData, 0, 0)
  const map = new CanvasTexture(canvas)
  configureTexture(map, repeat, SRGBColorSpace)

  const nCanvas = makeCanvas(size)
  const nCtx = nCanvas.getContext('2d')!
  nCtx.putImageData(nData, 0, 0)
  const normalMap = new CanvasTexture(nCanvas)
  configureTexture(normalMap, repeat, LinearSRGBColorSpace)

  const rCanvas = makeCanvas(size)
  const rCtx = rCanvas.getContext('2d')!
  rCtx.putImageData(rData, 0, 0)
  const roughnessMap = new CanvasTexture(rCanvas)
  configureTexture(roughnessMap, repeat, LinearSRGBColorSpace)

  return { map, normalMap, roughnessMap }
}
