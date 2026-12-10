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
}) {
  const brand = Boolean(brandTheme)
  return (
    <section
      className={`participant-surface quiz-enter space-y-4 rounded-2xl border p-5 shadow-sm ${
        brand
          ? 'border-[#1365B0]/30 border-l-[5px] border-l-[#F2AF00] bg-white/95 shadow-[#1365B0]/8'
          : 'border-blue-200/70 bg-white shadow-navy-900/5'
      }`}
    >
      <div>
        <div className="flex items-center gap-2">
          <Trophy className={`size-5 ${brand ? 'text-[#F2AF00]' : 'text-amber-600'}`} aria-hidden />
          <h2 className={`text-xl font-bold ${brand ? 'text-[#0C4578]' : 'text-navy-900'}`}>{title}</h2>
        </div>
        {subtitle ? <p className="mt-1 text-sm text-slate-600">{subtitle}</p> : null}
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
