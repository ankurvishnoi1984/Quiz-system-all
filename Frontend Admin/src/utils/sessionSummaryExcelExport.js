import ExcelJS from 'exceljs'
import { formatExcelDateTime, DEFAULT_LOCALE, DEFAULT_TIMEZONE } from './userLocale'

/** Standalone Session Summary export — kept for restore if reports are split again. */

const HV_HEADER_FILL = 'FF1365B0'
const HV_HEADER_FONT = 'FFFFFFFF'
const HV_GOLD = 'FFF2AF00'
const HV_TITLE_VALUE_FILL = 'FFFFF4D6'
const HV_META_LABEL_FILL = 'FFE8F3FB'
const HV_METRIC_VALUE_FILL = 'FFF0F7FC'
const HV_ZEBRA_FILL = 'FFF7FBFE'
const HV_RATE_HIGH_FILL = 'FFD9EBF8'
const HV_RATE_LOW_FILL = 'FFFADADD'
const HV_SECTION_FILL = 'FF0F3D6B'

function solidFill(argb) {
  return { type: 'pattern', pattern: 'solid', fgColor: { argb } }
}

function applyRateFill(cell, percent) {
  if (percent == null || Number.isNaN(Number(percent))) return
  const value = Number(percent)
  if (value >= 70) {
    cell.fill = solidFill(HV_RATE_HIGH_FILL)
  } else if (value < 40) {
    cell.fill = solidFill(HV_RATE_LOW_FILL)
  }
}

function styleTitleBanner(sheet, rowNumber, title, columnSpan = 2) {
  const row = sheet.getRow(rowNumber)
  row.height = 30
  sheet.mergeCells(rowNumber, 1, rowNumber, columnSpan)
  for (let col = 1; col <= columnSpan; col += 1) {
    const cell = row.getCell(col)
    cell.fill = solidFill(HV_HEADER_FILL)
    cell.border = {
      bottom: { style: 'medium', color: { argb: HV_GOLD } },
    }
  }
  const titleCell = row.getCell(1)
  titleCell.value = title || 'Session report'
  titleCell.font = { bold: true, size: 16, color: { argb: HV_HEADER_FONT } }
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' }
}

function styleSectionTitle(sheet, rowNumber, title, columnSpan = 2) {
  const row = sheet.getRow(rowNumber)
  row.height = 22
  sheet.mergeCells(rowNumber, 1, rowNumber, columnSpan)
  for (let col = 1; col <= columnSpan; col += 1) {
    const cell = row.getCell(col)
    cell.fill = solidFill(HV_SECTION_FILL)
    cell.border = {
      left: { style: 'medium', color: { argb: HV_GOLD } },
    }
  }
  const titleCell = row.getCell(1)
  titleCell.value = title
  titleCell.font = { bold: true, size: 12, color: { argb: HV_HEADER_FONT } }
  titleCell.alignment = { vertical: 'middle' }
}

function addKeyValueRows(sheet, rows, startRow = 1) {
  rows.forEach((entry, index) => {
    const [label, value, ratePercent, highlight] = entry
    const row = sheet.getRow(startRow + index)
    const labelCell = row.getCell(1)
    const valueCell = row.getCell(2)
    labelCell.value = label
    labelCell.font = { bold: true, color: { argb: 'FF0F172A' } }
    valueCell.value = value ?? '—'

    if (highlight === 'title') {
      row.height = 24
      labelCell.fill = solidFill(HV_HEADER_FILL)
      labelCell.font = { bold: true, color: { argb: HV_HEADER_FONT } }
      valueCell.fill = solidFill(HV_TITLE_VALUE_FILL)
      valueCell.font = { bold: true, size: 13, color: { argb: 'FF0F3D6B' } }
      valueCell.border = {
        left: { style: 'medium', color: { argb: HV_GOLD } },
        bottom: { style: 'thin', color: { argb: HV_GOLD } },
      }
    } else if (highlight === 'meta') {
      labelCell.fill = solidFill(HV_META_LABEL_FILL)
      valueCell.font = { bold: true }
    } else if (highlight === 'metric') {
      labelCell.fill = solidFill(HV_META_LABEL_FILL)
      valueCell.fill = solidFill(HV_METRIC_VALUE_FILL)
      valueCell.font = { bold: true, size: 12 }
    }

    if (ratePercent != null) applyRateFill(valueCell, ratePercent)
  })
  return startRow + rows.length
}

function styleHeaderRow(sheet, rowNumber, columnCount) {
  const row = sheet.getRow(rowNumber)
  row.font = { bold: true, color: { argb: HV_HEADER_FONT } }
  row.fill = solidFill(HV_HEADER_FILL)
  for (let col = 1; col <= columnCount; col += 1) {
    row.getCell(col).border = {
      bottom: { style: 'medium', color: { argb: HV_GOLD } },
    }
  }
}

function applyZebraRow(row, columnCount, isEven) {
  if (!isEven) return
  for (let col = 1; col <= columnCount; col += 1) {
    const cell = row.getCell(col)
    if (!cell.fill || cell.fill?.fgColor?.argb === '00000000') {
      cell.fill = solidFill(HV_ZEBRA_FILL)
    }
  }
}

export async function exportSessionSummaryExcel(
  report,
  { locale = DEFAULT_LOCALE, timezone = DEFAULT_TIMEZONE } = {},
) {
  if (!report?.session) {
    throw new Error('Report data is missing')
  }

  const formatDateTime = (value) => formatExcelDateTime(value, { locale, timezone })
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Quiz System'
  workbook.created = new Date()

  const summarySheet = workbook.addWorksheet('Summary')
  summarySheet.columns = [{ width: 28 }, { width: 40 }]

  styleTitleBanner(summarySheet, 1, report.session.title || 'Session report', 2)
  let nextRow = addKeyValueRows(
    summarySheet,
    [
      ['Session title', report.session.title, null, 'title'],
      ['Host', report.session.host_name, null, 'meta'],
      ['Department', report.session.department_name, null, 'meta'],
      ['Date', formatDateTime(report.session.date), null, 'meta'],
      ['Duration', report.session.duration_label, null, 'meta'],
      ['Status', report.session.status, null, 'meta'],
      ['Total joined', report.summary.total_joined, null, 'metric'],
      ['Total responded', report.summary.total_responded, null, 'metric'],
      [
        'Avg engagement rate',
        `${report.summary.avg_engagement_rate_percent}%`,
        report.summary.avg_engagement_rate_percent,
        'metric',
      ],
      ['Questions activated', report.summary.total_questions_activated, null, 'metric'],
      // Q&A feature disabled — re-enable when bringing Q&A back
      // ['Q&A asked', report.qa_summary.asked],
      // ['Q&A approved', report.qa_summary.approved],
      // ['Q&A answered', report.qa_summary.answered],
    ],
    3,
  )

  if (report.quiz_stats?.has_quiz_mode) {
    nextRow = addKeyValueRows(
      summarySheet,
      [
        ['Top score', report.quiz_stats.top_score, null, 'metric'],
        ['Average score', report.quiz_stats.avg_score, null, 'metric'],
      ],
      nextRow + 1,
    )
  }

  nextRow += 2
  styleSectionTitle(summarySheet, nextRow, 'Response timeline', 2)
  nextRow += 1

  const timelineHeader = summarySheet.getRow(nextRow)
  timelineHeader.getCell(1).value = 'Time bucket'
  timelineHeader.getCell(2).value = 'Responses'
  styleHeaderRow(summarySheet, nextRow, 2)
  nextRow += 1

  ;(report.response_timeline || []).forEach((bucket, index) => {
    const row = summarySheet.getRow(nextRow)
    row.getCell(1).value = bucket.bucket_label
    row.getCell(2).value = bucket.count
    applyZebraRow(row, 2, index % 2 === 1)
    nextRow += 1
  })

  function addBreakdownSection(sheet, title, questions, startRow) {
    styleSectionTitle(sheet, startRow, title, 7)
    let row = startRow + 1
    const header = sheet.getRow(row)
    header.getCell(1).value = 'Question #'
    header.getCell(2).value = 'Format'
    header.getCell(3).value = 'Question'
    header.getCell(4).value = 'Attempted'
    header.getCell(5).value = 'Item'
    header.getCell(6).value = 'Count'
    header.getCell(7).value = 'Percent'
    styleHeaderRow(sheet, row, 7)
    row += 1

    let dataIndex = 0
    for (const question of questions || []) {
      const options = question.options?.length
        ? question.options
        : [{ option_text: '—', count: 0, percent: 0 }]
      options.forEach((option, index) => {
        const dataRow = sheet.getRow(row)
        dataRow.getCell(1).value = index === 0 ? question.question_index : ''
        dataRow.getCell(2).value = index === 0 ? question.type_label || question.chart_type : ''
        dataRow.getCell(3).value = index === 0 ? question.question_text : ''
        dataRow.getCell(4).value =
          index === 0 ? Number(question.participants_attempted || 0) : ''
        dataRow.getCell(5).value = option.option_text
        dataRow.getCell(6).value = option.count
        const percentCell = dataRow.getCell(7)
        percentCell.value = option.percent != null ? `${option.percent}%` : '—'
        if (option.percent != null) applyRateFill(percentCell, option.percent)
        if (index === 0) {
          dataRow.getCell(1).font = { bold: true }
          dataRow.getCell(3).font = { bold: true, color: { argb: 'FF0F3D6B' } }
          dataRow.getCell(4).font = { bold: true }
          dataRow.getCell(3).fill = solidFill(HV_META_LABEL_FILL)
        }
        applyZebraRow(dataRow, 7, dataIndex % 2 === 1)
        dataIndex += 1
        row += 1
      })
    }
    return row + 1
  }

  const questionBreakdowns = [
    ...(report.survey_question_breakdowns || []),
    ...(report.standalone_question_breakdowns || []),
  ].sort((a, b) => Number(a.question_index || 0) - Number(b.question_index || 0))

  const questionSheet = workbook.addWorksheet('Question Summary')
  questionSheet.columns = [
    { width: 10 },
    { width: 18 },
    { width: 42 },
    { width: 12 },
    { width: 28 },
    { width: 10 },
    { width: 10 },
  ]
  styleTitleBanner(questionSheet, 1, report.session.title || 'Question Summary', 7)
  addBreakdownSection(questionSheet, 'Question Summary', questionBreakdowns, 3)

  const participantsSheet = workbook.addWorksheet('Participants')
  participantsSheet.columns = [{ width: 28 }, { width: 18 }, { width: 12 }]
  styleTitleBanner(participantsSheet, 1, report.session.title || 'Participants', 3)
  styleSectionTitle(participantsSheet, 3, 'Participants', 3)
  const participantHeader = participantsSheet.getRow(4)
  ;['Nickname', 'Responses submitted', 'Score'].forEach((label, index) => {
    participantHeader.getCell(index + 1).value = label
  })
  styleHeaderRow(participantsSheet, 4, 3)

  ;(report.participant_summaries || []).forEach((row, index) => {
    const dataRow = participantsSheet.getRow(5 + index)
    dataRow.getCell(1).value = row.nickname
    dataRow.getCell(2).value = row.responses_submitted
    dataRow.getCell(3).value = row.score
    applyZebraRow(dataRow, 3, index % 2 === 1)
  })

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  const safeTitle = String(report.session.title || '')
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .slice(0, 80)
  anchor.download = `${safeTitle || 'session-summary-report'}.xlsx`
  anchor.click()
  URL.revokeObjectURL(url)
}
