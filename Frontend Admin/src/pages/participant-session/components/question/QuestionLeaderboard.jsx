import { Trophy } from 'lucide-react'
import { ParticipantRankingList } from '../ParticipantRankingList'

export function QuestionLeaderboard({ entries, brandTheme = false }) {
  const rankedEntries = (entries || []).filter((entry) => Number(entry?.score ?? 0) > 0)
  const brand = Boolean(brandTheme)

  return (
    <div
      className={`quiz-enter rounded-2xl border p-4 ${
        brand
          ? 'border-[#1365B0]/30 border-l-[5px] border-l-[#F2AF00] bg-[linear-gradient(135deg,#FFFDF5_0%,#E8F3FB_65%,#FFFFFF_100%)] shadow-sm shadow-[#1365B0]/8'
          : 'border-amber-200 bg-amber-50'
      }`}
    >
      <p className={`text-sm font-bold ${brand ? 'text-[#0C4578]' : 'text-amber-900'}`}>
        <Trophy
          className={`mr-2 inline size-4 ${brand ? 'text-[#F2AF00]' : ''}`}
          aria-hidden
        />
        Question rankings
      </p>
      <div className="mt-3">
        <ParticipantRankingList
          entries={rankedEntries}
          timeMode="question"
          limit={5}
          compact
          paletteVariant={brand ? 'highvoltage' : 'default'}
          emptyMessage={
            (entries || []).length > 0
              ? 'No one gave a correct answer'
              : 'Rankings will appear as participants answer this question.'
          }
        />
      </div>
    </div>
  )
}
