import { useEffect, useState } from 'react'
import { Trophy } from 'lucide-react'
import { normalizeLeaderboardEntries } from '../../utils/leaderboard'

const PODIUM_ORDER = [
  { rank: 2, place: 'silver' },
  { rank: 1, place: 'gold' },
  { rank: 3, place: 'bronze' },
]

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

/** Professional metallic podium figures (gold / silver / bronze). */
const RANK_THEME = {
  1: {
    suit: '#1e3a5f',
    suitMid: '#2a4a73',
    suitLight: '#3d5f8a',
    shirt: '#f8fafc',
    tie: '#b45309',
    skin: '#e8b892',
    skinShadow: '#c48a62',
    skinHighlight: '#f3d2b5',
    hair: '#1f2937',
    medal: '#f6c945',
    medalMid: '#eab308',
    medalDark: '#a16207',
    glow: 'rgba(234, 179, 8, 0.4)',
  },
  2: {
    suit: '#334155',
    suitMid: '#475569',
    suitLight: '#64748b',
    shirt: '#f8fafc',
    tie: '#0ea5e9',
    skin: '#e2b48c',
    skinShadow: '#bc8760',
    skinHighlight: '#f0d0b2',
    hair: '#374151',
    medal: '#e2e8f0',
    medalMid: '#cbd5e1',
    medalDark: '#64748b',
    glow: 'rgba(148, 163, 184, 0.45)',
  },
  3: {
    suit: '#3f2e22',
    suitMid: '#5c4030',
    suitLight: '#7a5640',
    shirt: '#f8fafc',
    tie: '#c2410c',
    skin: '#d9a57a',
    skinShadow: '#b07d54',
    skinHighlight: '#ebc49f',
    hair: '#292524',
    medal: '#d97706',
    medalMid: '#f59e0b',
    medalDark: '#9a3412',
    glow: 'rgba(217, 119, 6, 0.38)',
  },
}

function PodiumMascot({ rank = 1, occupied = true }) {
  const theme = RANK_THEME[rank] || RANK_THEME[1]
  const gid = `podium-fig-${rank}`
  const poseDelay = rank === 1 ? '0s' : rank === 2 ? '0.2s' : '0.4s'
  const leftArm =
    rank === 1 ? 'M58 102 Q42 86 36 68' : rank === 2 ? 'M58 104 Q46 98 40 88' : 'M58 104 Q48 100 44 92'
  const rightArm =
    rank === 1 ? 'M102 102 Q118 86 124 68' : rank === 2 ? 'M102 104 Q118 90 128 78' : 'M102 104 Q114 98 120 90'
  const leftHand = rank === 1 ? [34, 64] : rank === 2 ? [38, 86] : [42, 90]
  const rightHand = rank === 1 ? [126, 64] : rank === 2 ? [130, 76] : [122, 88]

  return (
    <svg
      className={`present-podium-mascot present-podium-mascot--rank-${rank}${
        occupied ? '' : ' present-podium-mascot--empty'
      }`}
      viewBox="20 8 120 168"
      width="160"
      height="200"
      overflow="visible"
      aria-hidden
      style={{ animationDelay: poseDelay, filter: `drop-shadow(0 10px 18px ${theme.glow})` }}
    >
      <defs>
        <linearGradient id={`${gid}-suit`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={theme.suitLight} />
          <stop offset="45%" stopColor={theme.suitMid} />
          <stop offset="100%" stopColor={theme.suit} />
        </linearGradient>
        <linearGradient id={`${gid}-skin`} x1="30%" y1="15%" x2="80%" y2="90%">
          <stop offset="0%" stopColor={theme.skinHighlight} />
          <stop offset="55%" stopColor={theme.skin} />
          <stop offset="100%" stopColor={theme.skinShadow} />
        </linearGradient>
        <radialGradient id={`${gid}-medal`} cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#fff8e7" stopOpacity="0.95" />
          <stop offset="35%" stopColor={theme.medal} />
          <stop offset="75%" stopColor={theme.medalMid} />
          <stop offset="100%" stopColor={theme.medalDark} />
        </radialGradient>
        <linearGradient id={`${gid}-pant`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={theme.suitMid} />
          <stop offset="100%" stopColor={theme.suit} />
        </linearGradient>
        <filter id={`${gid}-soft`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur in="SourceAlpha" stdDeviation="1.2" result="b" />
          <feOffset dy="1" result="o" />
          <feMerge>
            <feMergeNode in="o" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <ellipse cx="80" cy="168" rx="28" ry="5" fill="rgba(15, 23, 42, 0.16)" />

      {/* Legs */}
      <path
        d="M66 128 L60 158"
        stroke={`url(#${gid}-pant)`}
        strokeWidth="11"
        strokeLinecap="round"
      />
      <path
        d="M94 128 L100 158"
        stroke={`url(#${gid}-pant)`}
        strokeWidth="11"
        strokeLinecap="round"
      />
      <ellipse cx="58" cy="160" rx="10" ry="4" fill="#0f172a" />
      <ellipse cx="102" cy="160" rx="10" ry="4" fill="#0f172a" />
      <ellipse cx="58" cy="158.5" rx="8" ry="2.2" fill="#1e293b" opacity="0.55" />
      <ellipse cx="102" cy="158.5" rx="8" ry="2.2" fill="#1e293b" opacity="0.55" />

      {/* Torso / blazer */}
      <path
        d="M54 92 Q54 84 80 82 Q106 84 106 92 L110 128 Q80 138 50 128 Z"
        fill={`url(#${gid}-suit)`}
        filter={`url(#${gid}-soft)`}
      />
      <path d="M68 86 L80 128 L92 86" fill={theme.shirt} opacity="0.95" />
      <path d="M80 88 L76 108 L80 112 L84 108 Z" fill={theme.tie} />
      <path d="M54 92 L66 86 L68 128 L52 124 Z" fill={theme.suit} opacity="0.35" />
      <path d="M106 92 L94 86 L92 128 L108 124 Z" fill={theme.suitLight} opacity="0.28" />

      {/* Arms */}
      <g className="present-podium-mascot-arm present-podium-mascot-arm--left">
        <path
          d={leftArm}
          fill="none"
          stroke={`url(#${gid}-suit)`}
          strokeWidth="9"
          strokeLinecap="round"
        />
        <circle cx={leftHand[0]} cy={leftHand[1]} r="7" fill={`url(#${gid}-skin)`} />
      </g>
      <g className="present-podium-mascot-arm present-podium-mascot-arm--right">
        <path
          d={rightArm}
          fill="none"
          stroke={`url(#${gid}-suit)`}
          strokeWidth="9"
          strokeLinecap="round"
        />
        <circle cx={rightHand[0]} cy={rightHand[1]} r="7" fill={`url(#${gid}-skin)`} />
      </g>

      {/* Medal */}
      <path
        d="M72 86 Q80 96 88 86"
        fill="none"
        stroke={theme.medalDark}
        strokeWidth="1.6"
        opacity="0.7"
      />
      <circle
        cx="80"
        cy="108"
        r="11"
        fill={`url(#${gid}-medal)`}
        stroke={theme.medalDark}
        strokeWidth="1.4"
      />
      <circle
        cx="80"
        cy="108"
        r="8"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.35"
        strokeWidth="1"
      />
      <text
        x="80"
        y="112"
        textAnchor="middle"
        fontSize="10"
        fontWeight="800"
        fill={rank === 2 ? '#334155' : '#78350f'}
        fontFamily="ui-sans-serif, system-ui, sans-serif"
      >
        {rank}
      </text>

      {/* Neck + head */}
      <rect x="74" y="58" width="12" height="12" rx="3" fill={`url(#${gid}-skin)`} />
      <ellipse cx="80" cy="46" rx="18" ry="20" fill={`url(#${gid}-skin)`} />
      <path
        d={
          rank === 1
            ? 'M62 42 Q80 28 98 42 Q98 34 80 30 Q62 34 62 42'
            : 'M64 40 Q80 30 96 40 Q94 34 80 32 Q66 34 64 40'
        }
        fill={theme.hair}
      />
      <ellipse cx="73" cy="46" rx="2.2" ry="2.6" fill="#1e293b" />
      <ellipse cx="87" cy="46" rx="2.2" ry="2.6" fill="#1e293b" />
      <circle cx="73.7" cy="45.3" r="0.7" fill="#fff" opacity="0.85" />
      <circle cx="87.7" cy="45.3" r="0.7" fill="#fff" opacity="0.85" />
      <path
        d="M76 54 Q80 57 84 54"
        fill="none"
        stroke={theme.skinShadow}
        strokeWidth="1.4"
        strokeLinecap="round"
        opacity="0.75"
      />

      {/* Rank accent rim light */}
      <ellipse
        cx="80"
        cy="46"
        rx="18.5"
        ry="20.5"
        fill="none"
        stroke={theme.medal}
        strokeOpacity="0.22"
        strokeWidth="1.5"
      />
    </svg>
  )
}

function RankBadge({ rank }) {
  const labels = { 1: '1st', 2: '2nd', 3: '3rd' }
  return (
    <span className={`present-podium-badge present-podium-badge--${rank}`} aria-hidden>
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
                  <PodiumMascot rank={rank} occupied={Boolean(entry)} />
                </div>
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
                <div className="present-podium-pedestal">
                  <RankBadge rank={rank} />
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
