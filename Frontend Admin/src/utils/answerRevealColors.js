/**
 * Correct / incorrect answer colors — mixed brand pattern (not flat Slido).
 * Correct keeps green as the meaning signal, mixed with High Voltage blue (#1365B0)
 * and gold (#F2AF00). Incorrect uses logo red (#DC222D) with soft slate warmth.
 */

export const ANSWER_CORRECT = {
  /** Semantic green (deeper / less “Slido emerald”) */
  green: '#1B8A5A',
  greenSoft: '#EDF8F1',
  greenText: '#14532D',
  greenRing: '#9AD4B8',
  /** Brand blue mix */
  blue: '#1365B0',
  blueSoft: '#EEF6FB',
  /** Gold accent for check badges */
  accent: '#F2AF00',
  border: '#1365B0',
  bg: '#EDF8F1',
  text: '#14532D',
  ring: '#9AD4B8',
  strong: '#1B8A5A',
  stroke: '#1B8A5A',
  badgeBg: '#D8F0E4',
}

export const ANSWER_WRONG = {
  border: '#DC222D',
  bg: '#FBF1F2',
  text: '#8F161E',
  ring: '#F0C4C7',
  strong: '#DC222D',
  badgeBg: '#F8E0E2',
}

/**
 * Mixed surface: soft green wash + brand-blue border + green left rail.
 * Reads as “correct” without a flat Slido green card.
 */
export const ANSWER_CORRECT_SURFACE =
  'border-[#1365B0]/45 border-l-[5px] border-l-[#1B8A5A] bg-[linear-gradient(135deg,#EDF8F1_0%,#EEF6FB_55%,#F8FBFD_100%)]'
export const ANSWER_CORRECT_SURFACE_STRONG =
  'border-[#1365B0]/60 border-l-[5px] border-l-[#1B8A5A] bg-[linear-gradient(135deg,#E4F5EC_0%,#E8F3FB_60%,#F7FAFC_100%)]'
export const ANSWER_CORRECT_TEXT = 'text-[#14532D]'
export const ANSWER_CORRECT_TEXT_MUTED = 'text-[#1B8A5A]'
export const ANSWER_CORRECT_BADGE =
  'bg-[#D8F0E4] text-[#14532D] ring-1 ring-[#1365B0]/25'
export const ANSWER_CORRECT_ICON = 'text-[#1B8A5A]'
/** Check chip: green fill + blue-tinted ring feel via shadow in UI */
export const ANSWER_CORRECT_SOLID = 'bg-[#1B8A5A] text-white shadow-[0_0_0_2px_rgba(19,101,176,0.25)]'

export const ANSWER_WRONG_SURFACE =
  'border-[#DC222D]/35 border-l-[5px] border-l-[#DC222D] bg-[linear-gradient(135deg,#FBF1F2_0%,#F8F7F7_70%,#FFFFFF_100%)]'
export const ANSWER_WRONG_SURFACE_STRONG =
  'border-[#DC222D]/55 border-l-[5px] border-l-[#DC222D] bg-[linear-gradient(135deg,#F8E8EA_0%,#F7F4F4_70%,#FFFFFF_100%)]'
export const ANSWER_WRONG_TEXT = 'text-[#8F161E]'
export const ANSWER_WRONG_ICON = 'text-[#DC222D]'
