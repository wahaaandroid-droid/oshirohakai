let ctx: AudioContext | null = null

export function resumeAudio() {
  if (!ctx) ctx = new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
}

function noiseBuffer(duration: number, amount = 1) {
  if (!ctx) return null
  const sampleRate = ctx.sampleRate
  const buffer = ctx.createBuffer(1, Math.floor(duration * sampleRate), sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.random() * 2 - 1) * amount
  }
  return buffer
}

function playBuffer(buf: AudioBuffer | null, gain: number, when = 0) {
  if (!ctx || !buf) return
  const src = ctx.createBufferSource()
  src.buffer = buf
  const g = ctx.createGain()
  g.gain.value = gain
  src.connect(g)
  g.connect(ctx.destination)
  src.start(ctx.currentTime + when)
}

export function playStoneImpact(strength: number) {
  if (!ctx) return
  const t = ctx.currentTime
  const dur = 0.22
  const osc = ctx.createOscillator()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(58, t)
  osc.frequency.exponentialRampToValueAtTime(32, t + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(Math.min(0.9, 0.18 + strength * 0.2), t + 0.02)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  osc.connect(g)
  g.connect(ctx.destination)
  osc.start(t)
  osc.stop(t + dur + 0.02)

  const nb = noiseBuffer(0.12, 0.7)
  playBuffer(nb, Math.min(0.35, 0.08 + strength * 0.12), 0)
}

export function playWoodShatter(strength: number) {
  if (!ctx) return
  const t = ctx.currentTime
  const dur = 0.14
  for (let i = 0; i < 6; i++) {
    const osc = ctx.createOscillator()
    osc.type = 'square'
    const f = 1800 + Math.random() * 2200
    osc.frequency.setValueAtTime(f, t + i * 0.008)
    osc.frequency.exponentialRampToValueAtTime(400, t + i * 0.008 + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t + i * 0.008)
    g.gain.exponentialRampToValueAtTime(0.06 * strength, t + i * 0.008 + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.008 + dur)
    osc.connect(g)
    g.connect(ctx.destination)
    osc.start(t + i * 0.008)
    osc.stop(t + i * 0.008 + dur + 0.02)
  }
}

export function playExplosion(strength: number) {
  if (!ctx) return
  const t = ctx.currentTime
  const dur = 0.45
  const osc = ctx.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(120, t)
  osc.frequency.exponentialRampToValueAtTime(28, t + dur)
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(900, t)
  filter.frequency.exponentialRampToValueAtTime(90, t + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(0.55 * Math.min(1.4, 0.5 + strength * 0.2), t + 0.03)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  osc.connect(filter)
  filter.connect(g)
  g.connect(ctx.destination)
  osc.start(t)
  osc.stop(t + dur + 0.05)

  const nb = noiseBuffer(0.35, 1)
  playBuffer(nb, Math.min(0.85, 0.35 + strength * 0.15), 0)
}
