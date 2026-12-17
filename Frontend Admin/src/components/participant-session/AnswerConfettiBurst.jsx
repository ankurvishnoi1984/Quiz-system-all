import { useEffect, useMemo, useState } from 'react'

const SHOW_MS = 3000

/** Deterministic pseudo-random so pieces don't jump between renders. */
function rand(seed) {
  const x = Math.sin(seed * 9301 + 49297) * 233280
  return x - Math.floor(x)
}

/** Cannons: bottom-left, bottom-right and a centre pop. */
const SOURCES = [
  { ox: 4, oy: 92, angleMin: -80, angleMax: -40, count: 18, power: 0.7 },
  { ox: 96, oy: 92, angleMin: -140, angleMax: -100, count: 18, power: 0.7 },
  { ox: 50, oy: 55, angleMin: -150, angleMax: -30, count: 16, power: 0.55 },
]

function buildPieces() {
  const pieces = []
  let n = 0
  SOURCES.forEach((src, sIdx) => {
    for (let i = 0; i < src.count; i += 1) {
      const seed = n + 1
      const angle = src.angleMin + rand(seed) * (src.angleMax - src.angleMin)
      const rad = (angle * Math.PI) / 180
      const speed = (260 + rand(seed + 11) * 360) * src.power
      const dx = Math.cos(rad) * speed
      const up = Math.sin(rad) * speed * 0.9
      const fall = 180 + rand(seed + 23) * 240
      pieces.push({
        id: n,
        color: (n % 8) + 1,
        shape: n % 3 === 0 ? 'round' : n % 3 === 1 ? 'ribbon' : 'rect',
        style: {
          '--ox': `${src.ox}%`,
          '--oy': `${src.oy}%`,
          '--dx': `${dx.toFixed(0)}px`,
          '--dx-mid': `${(dx * 0.72).toFixed(0)}px`,
          '--up': `${up.toFixed(0)}px`,
          '--fall': `${fall.toFixed(0)}px`,
          '--rot': `${Math.round((rand(seed + 5) - 0.5) * 1440)}deg`,
          animationDelay: `${(sIdx === 2 ? 0.25 : 0) + (i % 6) * 0.04 + (i > src.count / 2 ? 0.3 : 0)}s`,
          animationDuration: `${(1.8 + rand(seed + 7) * 0.8).toFixed(2)}s`,
        },
      })
      n += 1
    }
  })
  return pieces
}

/**
 * Big confetti blast when the participant's answer is correct after reveal.
 */
export function AnswerConfettiBurst({ active = false }) {
  const [show, setShow] = useState(false)
  const [burstKey, setBurstKey] = useState(0)
  const pieces = useMemo(buildPieces, [])

  useEffect(() => {
    if (!active) {
      setShow(false)
      return undefined
    }
    setBurstKey((k) => k + 1)
    setShow(true)
    const timer = window.setTimeout(() => setShow(false), SHOW_MS)
    return () => window.clearTimeout(timer)
  }, [active])

  if (!show) return null

  return (
    <div className="answer-confetti" aria-hidden key={burstKey}>
      {pieces.map((p) => (
        <span
          key={p.id}
          className={`answer-confetti-piece answer-confetti-piece--${p.color} answer-confetti-piece--${p.shape}`}
          style={p.style}
        />
      ))}
    </div>
  )
}

export default AnswerConfettiBurst
