import { useEffect, useState } from 'react'

const PIECE_COUNT = 18

/**
 * Short confetti burst when the participant's answer is correct after reveal.
 */
export function AnswerConfettiBurst({ active = false }) {
  const [show, setShow] = useState(false)
  const [burstKey, setBurstKey] = useState(0)

  useEffect(() => {
    if (!active) {
      setShow(false)
      return undefined
    }
    setBurstKey((k) => k + 1)
    setShow(true)
    const timer = window.setTimeout(() => setShow(false), 2200)
    return () => window.clearTimeout(timer)
  }, [active])

  if (!show) return null

  return (
    <div className="answer-confetti" aria-hidden key={burstKey}>
      {Array.from({ length: PIECE_COUNT }, (_, i) => (
        <span
          key={i}
          className={`answer-confetti-piece answer-confetti-piece--${(i % 6) + 1} ${
            i % 3 === 0
              ? 'answer-confetti-piece--round'
              : i % 3 === 1
                ? 'answer-confetti-piece--ribbon'
                : ''
          }`}
          style={{
            left: `${6 + ((i * 37) % 88)}%`,
            animationDelay: `${(i % 8) * 0.05}s`,
            animationDuration: `${1.4 + (i % 5) * 0.12}s`,
          }}
        />
      ))}
    </div>
  )
}

export default AnswerConfettiBurst
