/**
 * High Voltage Softwares / Netcast logo colors (logo.svg + log5.png).
 * Used across the Zoom in-meeting app; keep a light touch of product navy.
 */

export const HV = {
  blue: '#1365B0',
  blueSoft: '#E8F3FB',
  blueMid: '#D6E8F6',
  blueText: '#0C4578',
  red: '#DC222D',
  redSoft: '#FDECEC',
  gold: '#F2AF00',
  goldSoft: '#FFF6DB',
  goldText: '#8A6200',
  /** Existing product navy — keep as secondary accent */
  navy: '#1B4B6B',
  navySoft: '#E8EEF3',
  white: '#FFFFFF',
}

/** Rank rows for Zoom / High Voltage surfaces: gold → blue → red → navy → gold… */
export const HV_RANK_PALETTES = [
  {
    row: 'border-[#F2AF00]/55 bg-[#FFF6DB]/90',
    badge: 'bg-linear-to-br from-[#F2AF00] to-[#D97706]',
    score: 'text-[#8A6200]',
    scoreMuted: 'text-[#8A6200]/75',
    timeRing: 'ring-[#F2AF00]/45',
  },
  {
    row: 'border-[#1365B0]/40 bg-[#E8F3FB]/95',
    badge: 'bg-linear-to-br from-[#1365B0] to-[#0C4578]',
    score: 'text-[#0C4578]',
    scoreMuted: 'text-[#1365B0]/80',
    timeRing: 'ring-[#1365B0]/30',
  },
  {
    row: 'border-[#DC222D]/35 bg-[#FDECEC]/90',
    badge: 'bg-linear-to-br from-[#DC222D] to-[#A81820]',
    score: 'text-[#8F161E]',
    scoreMuted: 'text-[#DC222D]/80',
    timeRing: 'ring-[#DC222D]/30',
  },
  {
    row: 'border-[#1B4B6B]/30 bg-[#E8EEF3]/90',
    badge: 'bg-linear-to-br from-[#1B4B6B] to-[#0A1F2E]',
    score: 'text-[#0A1F2E]',
    scoreMuted: 'text-[#1B4B6B]/75',
    timeRing: 'ring-[#1B4B6B]/25',
  },
]

export function hvPaletteForRank(displayRank) {
  const n = Number(displayRank)
  if (!Number.isFinite(n) || n < 1) return HV_RANK_PALETTES[0]
  return HV_RANK_PALETTES[(n - 1) % HV_RANK_PALETTES.length]
}

export const HV_SHELL_BG =
  'bg-[linear-gradient(160deg,#DCEAF5_0%,#F3F7FA_42%,#EEF4F9_72%,#E8F0F6_100%)]'

export const HV_CARD =
  'rounded-xl border border-[#1365B0]/25 border-l-[4px] border-l-[#F2AF00] bg-white/95 shadow-sm shadow-[#1365B0]/8'

export const HV_CARD_SOFT =
  'rounded-xl border border-[#1365B0]/20 bg-[#E8F3FB]/55 shadow-sm'

export const HV_PILL =
  'rounded-full border border-[#1365B0]/25 bg-white px-2.5 py-1 text-xs font-semibold text-[#0C4578]'

export const HV_BTN_PRIMARY =
  'bg-[#1365B0] text-white shadow-sm shadow-[#1365B0]/25 hover:bg-[#0F5A9E]'

export const HV_BTN_SECONDARY =
  'border border-[#1365B0]/30 bg-white text-[#0C4578] hover:bg-[#E8F3FB]'
