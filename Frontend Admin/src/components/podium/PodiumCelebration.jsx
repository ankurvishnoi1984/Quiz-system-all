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

const RANK_THEME = {
  1: {
    skin: '#fcd34d',
    skinDeep: '#f59e0b',
    skinShine: '#fef9c3',
    shirt: '#7c3aed',
    shirtMid: '#8b5cf6',
    shirtDark: '#5b21b6',
    pants: '#4c1d95',
    shoes: '#1e1b4b',
    medal: '#fbbf24',
    medalRim: '#d97706',
    accent: '#f472b6',
    accent2: '#38bdf8',
    glow: 'rgba(251, 191, 36, 0.35)',
  },
  2: {
    skin: '#fde68a',
    skinDeep: '#f59e0b',
    skinShine: '#fffbeb',
    shirt: '#0284c7',
    shirtMid: '#38bdf8',
    shirtDark: '#0369a1',
    pants: '#0c4a6e',
    shoes: '#082f49',
    medal: '#e2e8f0',
    medalRim: '#94a3b8',
    accent: '#67e8f9',
    accent2: '#a5b4fc',
    glow: 'rgba(56, 189, 248, 0.3)',
  },
  3: {
    skin: '#fdba74',
    skinDeep: '#ea580c',
    skinShine: '#ffedd5',
    shirt: '#c2410c',
    shirtMid: '#f97316',
    shirtDark: '#9a3412',
    pants: '#7c2d12',
    shoes: '#431407',
    medal: '#fb923c',
    medalRim: '#c2410c',
    accent: '#fde047',
    accent2: '#fdba74',
    glow: 'rgba(249, 115, 22, 0.28)',
  },
}

function PodiumMascot({ rank = 1, occupied = true }) {
  const theme = RANK_THEME[rank] || RANK_THEME[1]
  const gid = `podium-mascot-${rank}`
  const armBoost = rank === 1 ? 26 : rank === 2 ? 16 : 12
  const bounceDelay = rank === 1 ? '0s' : rank === 2 ? '0.15s' : '0.3s'

  return (
    <svg
      className={`present-podium-mascot present-podium-mascot--rank-${rank}${
        occupied ? '' : ' present-podium-mascot--empty'
      }`}
      viewBox="-20 0 200 170"
      width="200"
      height="170"
      overflow="visible"
      aria-hidden
      style={{ animationDelay: bounceDelay, filter: `drop-shadow(0 8px 14px ${theme.glow})` }}
    >
      <ellipse cx="80" cy="88" rx="50" ry="44" fill={theme.skinShine} opacity="0.35" />
      <ellipse cx="80" cy="158" rx="34" ry="6" fill="rgba(15, 23, 42, 0.12)" />

      {rank === 1 ? (
        <>
          <g className="present-podium-streamer present-podium-streamer--left" opacity="0.95">
            <path
              d="M28 28 Q18 55 32 78 Q12 95 24 118"
              fill="none"
              stroke={theme.accent}
              strokeWidth="4"
              strokeLinecap="round"
            />
            <path
              d="M40 22 Q22 48 38 72"
              fill="none"
              stroke={theme.accent2}
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <circle cx="24" cy="118" r="5" fill={theme.accent} />
            <circle cx="38" cy="72" r="4" fill={theme.accent2} />
          </g>
          <g className="present-podium-streamer present-podium-streamer--right" opacity="0.95">
            <path
              d="M132 28 Q142 55 128 78 Q148 95 136 118"
              fill="none"
              stroke="#34d399"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <path
              d="M120 22 Q138 48 122 72"
              fill="none"
              stroke="#a78bfa"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <circle cx="136" cy="118" r="5" fill="#34d399" />
            <circle cx="122" cy="72" r="4" fill="#a78bfa" />
          </g>
        </>
      ) : null}

      {/* Crown / laurels by rank */}
      {rank === 1 ? (
        <>
          <path d="M52 42 L80 8 L108 42 Z" fill={theme.shirt} />
          <path d="M52 42 L80 8 L90 42 Z" fill={theme.shirtMid} opacity="0.55" />
          <circle cx="80" cy="10" r="7" fill={theme.medal} stroke={theme.medalRim} strokeWidth="1.5" />
          <circle cx="80" cy="10" r="3" fill="#fff7ed" />
          <ellipse cx="80" cy="42" rx="30" ry="6" fill={theme.pants} />
        </>
      ) : rank === 2 ? (
        <>
          <ellipse cx="80" cy="34" rx="28" ry="10" fill={theme.shirtDark} />
          <path
            d="M54 36 Q80 18 106 36"
            fill="none"
            stroke={theme.medal}
            strokeWidth="5"
            strokeLinecap="round"
          />
          <circle cx="80" cy="22" r="5" fill={theme.medal} stroke={theme.medalRim} strokeWidth="1.2" />
        </>
      ) : (
        <>
          <path d="M56 40 Q80 22 104 40" fill="none" stroke={theme.medalRim} strokeWidth="4" />
          <path d="M62 40 Q80 28 98 40" fill="none" stroke={theme.medal} strokeWidth="3" />
          <circle cx="80" cy="26" r="4.5" fill={theme.medal} stroke={theme.medalRim} strokeWidth="1.1" />
        </>
      )}

      {/* Head */}
      <circle cx="80" cy="68" r="30" fill={theme.skin} />
      <circle cx="80" cy="68" r="30" fill={`url(#${gid}-shine)`} />
      <ellipse cx="68" cy="62" rx="9" ry="6" fill={theme.skinShine} opacity="0.5" />
      <ellipse cx="58" cy="76" rx="6.5" ry="4" fill="#fb7185" opacity="0.4" />
      <ellipse cx="102" cy="76" rx="6.5" ry="4" fill="#fb7185" opacity="0.4" />
      <ellipse cx="68" cy="64" rx="5" ry="6" fill="#1e3a5f" />
      <ellipse cx="92" cy="64" rx="5" ry="6" fill="#1e3a5f" />
      <circle cx="70" cy="62" r="1.8" fill="#fff" />
      <circle cx="94" cy="62" r="1.8" fill="#fff" />
      <path
        d="M66 78 Q80 92 94 78"
        fill="none"
        stroke="#1e3a5f"
        strokeWidth="3.2"
        strokeLinecap="round"
      />

      {/* Body + medal */}
      <path
        d="M54 98 Q54 92 80 90 Q106 92 106 98 L110 126 Q80 136 50 126 Z"
        fill={theme.shirt}
      />
      <path d="M62 98 Q80 94 98 98 L100 120 Q80 126 60 120 Z" fill={theme.shirtMid} />
      <circle cx="80" cy="112" r="10" fill={theme.medal} stroke={theme.medalRim} strokeWidth="2" />
      <text
        x="80"
        y="116"
        textAnchor="middle"
        fontSize="11"
        fontWeight="800"
        fill={rank === 2 ? '#334155' : '#78350f'}
        fontFamily="system-ui, sans-serif"
      >
        {rank}
      </text>

      {/* Arms — 1st both up, 2nd wave, 3rd small cheer */}
      <g className="present-podium-mascot-arm present-podium-mascot-arm--left">
        <animateTransform
          attributeName="transform"
          type="rotate"
          values={`0 54 104; -${armBoost} 54 104; 0 54 104`}
          keyTimes="0; 0.5; 1"
          dur={rank === 1 ? '1.05s' : '1.35s'}
          repeatCount="indefinite"
          calcMode="spline"
          keySplines="0.42 0 0.58 1; 0.42 0 0.58 1"
        />
        <path
          d={rank === 3 ? 'M54 104 Q40 96 34 78' : 'M54 104 Q34 88 28 64'}
          fill="none"
          stroke={theme.skin}
          strokeWidth="10"
          strokeLinecap="round"
        />
        <ellipse
          cx={rank === 3 ? 32 : 24}
          cy={rank === 3 ? 72 : 54}
          rx="10"
          ry="12"
          fill={theme.skin}
          stroke={theme.skinDeep}
          strokeWidth="1"
        />
      </g>
      <g className="present-podium-mascot-arm present-podium-mascot-arm--right">
        <animateTransform
          attributeName="transform"
          type="rotate"
          values={`0 106 104; ${armBoost} 106 104; 0 106 104`}
          keyTimes="0; 0.5; 1"
          dur={rank === 1 ? '1.05s' : rank === 2 ? '1.2s' : '1.45s'}
          repeatCount="indefinite"
          calcMode="spline"
          keySplines="0.42 0 0.58 1; 0.42 0 0.58 1"
        />
        <path
          d={rank === 2 ? 'M106 104 Q128 92 138 70' : rank === 3 ? 'M106 104 Q120 96 126 78' : 'M106 104 Q126 88 132 64'}
          fill="none"
          stroke={theme.skin}
          strokeWidth="10"
          strokeLinecap="round"
        />
        <ellipse
          cx={rank === 2 ? 140 : rank === 3 ? 128 : 136}
          cy={rank === 2 ? 64 : rank === 3 ? 72 : 54}
          rx="10"
          ry="12"
          fill={theme.skin}
          stroke={theme.skinDeep}
          strokeWidth="1"
        />
      </g>

      <path d="M66 126 L62 150" stroke={theme.pants} strokeWidth="9" strokeLinecap="round" />
      <path d="M94 126 L98 150" stroke={theme.pants} strokeWidth="9" strokeLinecap="round" />
      <ellipse cx="60" cy="152" rx="11" ry="4.5" fill={theme.shoes} />
      <ellipse cx="100" cy="152" rx="11" ry="4.5" fill={theme.shoes} />

      <defs>
        <radialGradient id={`${gid}-shine`} cx="35%" cy="30%" r="65%">
          <stop offset="0%" stopColor={theme.skinShine} stopOpacity="0.55" />
          <stop offset="55%" stopColor={theme.skin} stopOpacity="0" />
          <stop offset="100%" stopColor={theme.skinDeep} stopOpacity="0.28" />
        </radialGradient>
      </defs>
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
