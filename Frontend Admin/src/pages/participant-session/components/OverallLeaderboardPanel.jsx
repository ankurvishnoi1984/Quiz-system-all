import { Trophy } from 'lucide-react'
import { ParticipantRankingList } from './ParticipantRankingList'

export function OverallLeaderboardPanel({
  leaderboard,
  sessionStatus,
  isLoading = false,
  title = 'Overall Rankings',
  subtitle = null,
  viewerEntry = null,
  highlightParticipantId = null,
  topN = 10,
  brandTheme = false,
  compact = false,
}) {
  const brand = Boolean(brandTheme)
  return (
    <section
      className={`participant-surface quiz-enter rounded-2xl border shadow-sm ${
        compact ? 'space-y-3 p-3' : 'space-y-4 p-5'
      } ${
        brand
          ? 'border-[#1365B0]/30 border-l-[5px] border-l-[#F2AF00] bg-[linear-gradient(160deg,#FFFFFF_0%,#E8F3FB_55%,#FFFDF5_100%)] shadow-[#1365B0]/8'
          : 'border-blue-200/70 bg-white shadow-navy-900/5'
      }`}
    >
      <div>
        <div className="flex items-center gap-2">
          <span
            className={`grid shrink-0 place-items-center rounded-xl ${
              compact ? 'size-8' : 'size-9'
            } ${
              brand
                ? 'bg-linear-to-br from-[#F2AF00] to-[#D97706] text-white shadow-sm shadow-[#F2AF00]/35'
                : 'bg-amber-100 text-amber-700'
            }`}
          >
            <Trophy className={compact ? 'size-4' : 'size-5'} aria-hidden />
          </span>
          <div className="min-w-0">
            <h2
              className={`font-bold ${compact ? 'text-base' : 'text-xl'} ${
                brand ? 'text-[#0C4578]' : 'text-navy-900'
              }`}
            >
              {title}
            </h2>
            {subtitle ? (
              <p className={`text-slate-600 ${compact ? 'mt-0.5 text-xs' : 'mt-1 text-sm'}`}>
                {subtitle}
              </p>
            ) : brand ? (
              <p className={`text-[#1365B0]/80 ${compact ? 'mt-0.5 text-[11px]' : 'mt-1 text-sm'}`}>
                Live session standings
              </p>
            ) : null}
          </div>
        </div>
      </div>

      {isLoading ? (
        <p className="text-sm text-slate-600">Loading rankings…</p>
      ) : (
        <ParticipantRankingList
          entries={leaderboard}
          timeMode="session"
          limit={topN}
          highlightParticipantId={highlightParticipantId}
          viewerEntry={viewerEntry}
          paletteVariant={brand ? 'highvoltage' : 'default'}
          compact={compact}
          emptyMessage={
            sessionStatus === 'completed'
              ? 'No scores were recorded for this session.'
              : 'No scores yet. Rankings update as participants answer quiz questions.'
          }
        />
      )}
    </section>
  )
}
