import { useEffect, useState } from 'react'
import { Trophy } from 'lucide-react'
import { normalizeLeaderboardEntries } from '../../utils/leaderboard'
import podiumFirst from '../../assets/podium/podium-1.png'
import podiumSecond from '../../assets/podium/podium-2.png'
import podiumThird from '../../assets/podium/podium-3.png'

const PODIUM_ORDER = [
  { rank: 2, place: 'silver' },
  { rank: 1, place: 'gold' },
  { rank: 3, place: 'bronze' },
]

const PODIUM_CHARACTER = {
  1: podiumFirst,
  2: podiumSecond,
  3: podiumThird,
}

const CONFETTI_PIECES = Array.from({ length: 64 }, (_, i) => i)

/** Fixed burst positions; density class toggles how many are active. */
const FIREWORK_BURSTS = [
  { top: '10%', left: '12%', color: 1, delay: '0s' },
  { top: '18%', left: '78%', color: 2, delay: '0.4s' },
  { top: '8%', left: '48%', color: 3, delay: '0.8s' },
  { top: '28%', left: '28%', color: 4, delay: '1.1s' },
  { top: '22%', left: '62%', color: 5, delay: '1.5s' },
  { top: '14%', left: '88%', color: 6, delay: '0.2s' },
  { top: '32%', left: '8%', color: 1, delay: '1.8s' },
  { top: '6%', left: '32%', color: 2, delay: '0.6s' },
  { top: '26%', left: '92%', color: 3, delay: '1.3s' },
  { top: '12%', left: '58%', color: 4, delay: '2s' },
  { top: '36%', left: '42%', color: 5, delay: '0.9s' },
  { top: '16%', left: '18%', color: 6, delay: '1.6s' },
]

const FIREWORK_SPARKS = Array.from({ length: 12 }, (_, i) => i)

const RANK_LABEL = { 1: 'Winner', 2: 'Runner-up', 3: 'Third place' }

function PodiumCharacter({ rank, occupied = true }) {
  return (
    <img
      src={PODIUM_CHARACTER[rank]}
      alt=""
      draggable={false}
      className={`present-podium-mascot present-podium-mascot--rank-${rank}${
        occupied ? '' : ' present-podium-mascot--empty'
      }`}
      style={{ animationDelay: `${rank === 1 ? 0 : rank === 2 ? 0.25 : 0.5}s` }}
      aria-hidden
    />
  )
}

function RankBadge({ rank }) {
  const labels = { 1: '1st', 2: '2nd', 3: '3rd' }
  return (
    <span
      className={`present-podium-badge present-podium-badge--${rank}`}
      title={RANK_LABEL[rank]}
      aria-hidden
    >
      {labels[rank] || rank}
    </span>
  )
}

/**
 * Shared Top 3 celebration stage used by Present Mode and participant ending screens.
 */
export function PodiumCelebration({ leaderboard, showTitle = true, className = '' }) {
  const [fireworksHigh, setFireworksHigh] = useState(true)
  const top3 = normalizeLeaderboardEntries(leaderboard).slice(0, 3)
  const byRank = {
    1: top3[0] || null,
    2: top3[1] || null,
    3: top3[2] || null,
  }

  useEffect(() => {
    const id = window.setInterval(() => {
      setFireworksHigh((prev) => !prev)
    }, 3500)
    return () => window.clearInterval(id)
  }, [])

  return (
    <div
      className={`present-podium flex min-h-0 flex-1 flex-col ${
        fireworksHigh ? 'present-podium--fireworks-high' : 'present-podium--fireworks-low'
      } ${className}`.trim()}
    >
      {showTitle ? (
        <div className="present-podium-heading mb-[clamp(0.35rem,1.2vh,0.85rem)] flex shrink-0 flex-col items-center justify-center gap-0.5 px-2 text-center">
          <div className="flex items-center justify-center gap-2 sm:gap-3">
            <Trophy
              className="size-[clamp(1.75rem,4vw,2.75rem)] text-amber-500 present-podium-title-icon"
              aria-hidden
            />
            <h2 className="present-podium-title text-[clamp(1.75rem,5.5vw,3.25rem)] font-extrabold leading-tight tracking-tight">
              Congratulations
            </h2>
          </div>
          <p className="present-podium-subtitle text-[clamp(0.95rem,2.2vw,1.35rem)] font-bold uppercase tracking-[0.18em]">
            Top 3
          </p>
        </div>
      ) : null}

      <div className="present-podium-stage relative flex min-h-0 flex-1 flex-col items-center justify-end overflow-visible px-[clamp(0.35rem,1.5vw,1.25rem)] pb-[clamp(0.35rem,1.5vh,1rem)] pt-[clamp(0.25rem,1vh,0.75rem)]">
        <div className="present-podium-glow" aria-hidden />

        <div className="present-podium-fireworks" aria-hidden>
          {FIREWORK_BURSTS.map((burst, idx) => (
            <span
              key={idx}
              className={`present-podium-firework present-podium-firework--${burst.color} ${
                idx >= 6 ? 'present-podium-firework--extra' : ''
              }`}
              style={{
                top: burst.top,
                left: burst.left,
                animationDelay: burst.delay,
              }}
            >
              <span className="present-podium-firework-core" />
              {FIREWORK_SPARKS.map((spark) => (
                <span
                  key={spark}
                  className="present-podium-firework-spark"
                  style={{
                    '--spark-angle': `${spark * 30}deg`,
                    animationDelay: burst.delay,
                  }}
                />
              ))}
            </span>
          ))}
        </div>

        <div className="present-podium-confetti" aria-hidden>
          {CONFETTI_PIECES.map((i) => (
            <span
              key={i}
              className={`present-podium-confetti-piece present-podium-confetti-piece--${(i % 12) + 1} ${
                i % 5 === 0 ? 'present-podium-confetti-piece--round' : ''
              } ${i % 7 === 0 ? 'present-podium-confetti-piece--ribbon' : ''}`}
              style={{
                left: `${2 + ((i * 11) % 96)}%`,
                animationDelay: `${(i % 16) * 0.12}s`,
                animationDuration: `${2.1 + (i % 7) * 0.35}s`,
              }}
            />
          ))}
        </div>

        <div className="present-podium-row flex w-full max-w-6xl items-end justify-center gap-[clamp(0.35rem,2.5vw,2rem)]">
          {PODIUM_ORDER.map(({ rank, place }) => {
            const entry = byRank[rank]
            return (
              <div
                key={rank}
                className={`present-podium-seat present-podium-seat--${place} present-podium-seat--rank-${rank}`}
                style={{
                  animationDelay: `${rank === 1 ? 0.15 : rank === 2 ? 0.05 : 0.28}s`,
                }}
              >
                <div className="present-podium-mascot-wrap present-podium-mascot-wrap--seat">
                  <PodiumCharacter rank={rank} occupied={Boolean(entry)} />
                </div>
                <div className="present-podium-pedestal">
                  <RankBadge rank={rank} />
                  <div className="present-podium-info">
                    {entry ? (
                      <>
                        <p className="present-podium-name truncate" title={entry.name}>
                          {entry.name}
                        </p>
                        <p className="present-podium-score tabular-nums">
                          {entry.score}
                          <span className="present-podium-pts"> pts</span>
                        </p>
                      </>
                    ) : (
                      <p className="present-podium-empty">—</p>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
