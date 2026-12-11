import { useEffect } from 'react'
import { PodiumCelebration } from '../../../components/podium/PodiumCelebration'
import { playPodiumCelebration } from '../../../utils/timerSounds'

export function ParticipantPodiumPanel({ leaderboard, compact = false }) {
  useEffect(() => {
    playPodiumCelebration()
  }, [])

  return (
    <section
      className={`present-podium quiz-enter flex flex-1 flex-col ${
        compact
          ? 'min-h-0 overflow-hidden rounded-2xl border border-[#1365B0]/25 border-l-[5px] border-l-[#F2AF00] bg-[linear-gradient(160deg,#FFFDF5_0%,#E8F3FB_45%,#FFFFFF_100%)] p-2 shadow-sm shadow-[#1365B0]/8'
          : 'min-h-[min(85dvh,720px)]'
      }`}
      aria-label="Top 3 celebration podium"
    >
      <PodiumCelebration leaderboard={leaderboard} className={compact ? 'min-h-0' : ''} />
    </section>
  )
}
