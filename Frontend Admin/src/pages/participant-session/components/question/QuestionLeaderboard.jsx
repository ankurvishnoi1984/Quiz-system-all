import { Trophy } from 'lucide-react'
import { ParticipantRankingList } from '../ParticipantRankingList'

export function QuestionLeaderboard({ entries, brandTheme = false }) {
  const rankedEntries = (entries || []).filter((entry) => Number(entry?.score ?? 0) > 0)
  const brand = Boolean(brandTheme)

  return (
    <div
      className={`quiz-enter rounded-2xl border p-4 ${
        brand
          ? 'border-[#C98A00]/35 border-l-[5px] border-l-[#E5A100] bg-[linear-gradient(135deg,#FFF8E8_0%,#FFFDF5_55%,#FFFFFF_100%)] shadow-sm shadow-[#E5A100]/12'
          : 'border-orange-200 border-l-[5px] border-l-orange-500 bg-orange-50'
      }`}
    >
      <p className={`text-sm font-bold ${brand ? 'text-[#7A5200]' : 'text-orange-950'}`}>
        <Trophy
          className={`mr-2 inline size-4 ${brand ? 'text-[#E5A100]' : 'text-orange-600'}`}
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
