import { BarChart3 } from 'lucide-react'
import { EmojiBarChart } from '../../../../components/emoji/EmojiBarChart'
import WordCloudChart from '../../../../components/charts/WordCloudChart'
import {
  buildParticipantSurveyResultsView,
  getParticipantResultsTitle,
} from '../../../../utils/participantSurveyResults'

function ResponseCountChip({ total, brand }) {
  const label = total === 1 ? 'response' : 'responses'
  if (brand) {
    return (
      <div
        className="flex min-w-[4.25rem] shrink-0 flex-col items-center justify-center rounded-xl bg-[#1365B0] px-2.5 py-1.5 text-white shadow-sm shadow-[#1365B0]/25"
        style={{ boxShadow: 'inset 0 3px 0 0 #F2AF00' }}
        aria-label={`${total} ${label}`}
      >
        <span className="text-lg font-extrabold leading-none tabular-nums">{total}</span>
        <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-wide text-white/90">
          {label}
        </span>
      </div>
    )
  }
  return (
    <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-sky-900 shadow-sm">
      {total} {label}
    </span>
  )
}

function ResultBar({ label, count, percent, meta, brand }) {
  return (
    <div className="space-y-1">
      <div className="flex items-start justify-between gap-3 text-sm">
        <span className="font-medium text-slate-800">{label}</span>
        <span
          className={`shrink-0 text-xs font-semibold ${brand ? 'text-[#0C4578]' : 'text-sky-800'}`}
        >
          {count} · {percent}%
        </span>
      </div>
      <div className={`h-2 overflow-hidden rounded-full ${brand ? 'bg-[#D6E8F6]' : 'bg-sky-100'}`}>
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            brand
              ? 'bg-linear-to-r from-[#1365B0] to-[#1B4B6B]'
              : 'bg-linear-to-r from-sky-500 to-blue-600'
          }`}
          style={{ width: `${Math.max(percent, count > 0 ? 4 : 0)}%` }}
        />
      </div>
      {meta ? <p className="text-[11px] text-slate-500">{meta}</p> : null}
    </div>
  )
}

export function QuestionSurveyResults({ question, results, isLoading, brandTheme = false }) {
  const view = buildParticipantSurveyResultsView(question, results)
  const resultsTitle = getParticipantResultsTitle(question)
  const brand = Boolean(brandTheme)

  return (
    <div
      className={`rounded-2xl border p-4 ${
        brand
          ? 'border-[#1365B0]/35 border-l-[5px] border-l-[#1365B0] bg-[linear-gradient(135deg,#F4F9FD_0%,#E4F0FA_65%,#FFFFFF_100%)] shadow-sm shadow-[#1365B0]/10'
          : 'border-teal-200 border-l-[5px] border-l-teal-500 bg-teal-50/80'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className={`text-sm font-bold ${brand ? 'text-[#0C4578]' : 'text-teal-950'}`}>
            <BarChart3 className="mr-2 inline size-4" />
            {resultsTitle}
          </p>
          <p className={`mt-1 text-xs ${brand ? 'text-[#1365B0]/85' : 'text-teal-900/80'}`}>
            Anonymous group results · no names shown
          </p>
        </div>
        {view?.totalResponses != null ? (
          <ResponseCountChip total={view.totalResponses} brand={brand} />
        ) : null}
      </div>

      {isLoading ? (
        <p className={`mt-3 text-sm ${brand ? 'text-[#0C4578]/80' : 'text-teal-900/80'}`}>
          Loading results…
        </p>
      ) : !view || view.totalResponses === 0 ? (
        <p className={`mt-3 text-sm ${brand ? 'text-[#0C4578]/80' : 'text-teal-900/80'}`}>
          Results will appear here as more people respond.
        </p>
      ) : view.kind === 'rating' ? (
        <div className="mt-4 space-y-4">
          {view.averageRating != null ? (
            <p className="text-sm font-semibold text-navy-900">
              Average rating:{' '}
              <span className={brand ? 'text-[#1365B0]' : 'text-sky-800'}>{view.averageRating}</span>
            </p>
          ) : null}
          <div className="space-y-3">
            {view.rows.map((row) => (
              <ResultBar
                key={row.label}
                label={`★ ${row.label}`}
                count={row.count}
                percent={row.percent}
                brand={brand}
              />
            ))}
          </div>
        </div>
      ) : view.kind === 'emoji_reaction' ? (
        <div className="mt-4">
          <EmojiBarChart
            rows={view.rows.map((row) => ({
              emoji: row.label,
              count: row.count,
              percent: row.percent,
              optionId: row.label,
            }))}
            total={view.totalResponses}
            size="sm"
          />
        </div>
      ) : view.kind === 'word_cloud' ? (
        <div className="mt-4 h-56">
          <WordCloudChart
            words={view.rows.map((row) => ({ text: row.label, count: row.count }))}
            emptyLabel="Results will appear here as more people respond."
            size="sm"
          />
        </div>
      ) : view.kind === 'text' ? (
        <p className={`mt-3 text-sm ${brand ? 'text-[#0C4578]/80' : 'text-teal-900/80'}`}>
          {view.totalResponses} open-text response{view.totalResponses === 1 ? '' : 's'} collected.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {view.topLabel ? (
            <p className="text-sm font-semibold text-navy-900">
              Most chosen:{' '}
              <span className={brand ? 'text-[#1365B0]' : 'text-sky-800'}>{view.topLabel}</span>
            </p>
          ) : null}
          {view.rows.map((row) => (
            <ResultBar
              key={row.label}
              label={row.label}
              count={row.count}
              percent={row.percent}
              meta={row.meta}
              brand={brand}
            />
          ))}
        </div>
      )}
    </div>
  )
}
