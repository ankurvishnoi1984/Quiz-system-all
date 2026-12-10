/**
 * Server-side combined session report workbook.
 * Matches Frontend Admin `exportCombinedSessionReportExcel` (Download report).
 */
const ExcelJS = require("exceljs");
const {
  Question,
  QuestionOption,
  Response,
  Participant,
  Session,
  User
} = require("../models");
const {
  formatDateTimeInZone,
  DEFAULT_LOCALE,
  DEFAULT_TIMEZONE
} = require("../utils/userLocale");
const { resolveSessionTimezone } = require("../utils/sessionDateTime");

function getEffectiveQuestionType(question) {
  if (!question) return "";
  const normalize = (type) => String(type || "").trim().toLowerCase();
  if (question.question_type === "survey") {
    return normalize(question.survey_subtype || "mcq");
  }
  return normalize(question.question_type);
}

function getSessionReports(sessionId) {
  const {
    getSessionSummaryReportForHost,
    getSessionParticipantsReportForHost
  } = require("./session-report.service");
  return Promise.all([
    getSessionSummaryReportForHost(sessionId),
    getSessionParticipantsReportForHost(sessionId)
  ]);
}

function joinTypeContactFields(joinType) {
  const type = String(joinType || "");
  return {
    includeEmail: type === "name_email" || type === "name_email_mobile",
    includeMobile: type === "name_mobile" || type === "name_email_mobile",
    includeIp: type === "name" || type === "anonymous"
  };
}

function formatDateTime(value, { locale, timezone } = {}) {
  if (!value) return "—";
  return (
    formatDateTimeInZone(value, {
      locale: locale || DEFAULT_LOCALE,
      timezone: timezone || DEFAULT_TIMEZONE
    }) || "—"
  );
}

async function resolveReportLocaleContext(sessionId) {
  const session = await Session.findByPk(sessionId, {
    attributes: ["session_id", "timezone", "host_id"],
    include: [
      {
        model: User,
        attributes: ["user_id", "locale", "timezone"],
        required: false
      }
    ]
  });
  const host = session?.User || null;
  return {
    locale: host?.locale || DEFAULT_LOCALE,
    timezone: resolveSessionTimezone(session, host?.timezone || DEFAULT_TIMEZONE)
  };
}

function formatQuizSubmitTimeParticipant(responseTimeMs) {
  if (responseTimeMs == null || Number.isNaN(Number(responseTimeMs))) return "—";
  const total = Math.max(0, Math.round(Number(responseTimeMs)));
  const seconds = Math.floor(total / 1000);
  const millis = total % 1000;
  return `${seconds}.${String(millis).padStart(3, "0")} s/ms`;
}

function apiQuestionTypeToUi(type) {
  const mapping = {
    mcq: "MCQ",
    poll: "Poll",
    survey: "Survey",
    word_cloud: "Word Cloud",
    rating: "Rating",
    open_text: "Text",
    true_false: "True/False",
    ranking: "Ranking",
    emoji_reaction: "Emoji Reaction",
    fill_blank: "Text"
  };
  return mapping[type] || type || "Text";
}

function addKeyValueRows(sheet, rows, startRow = 1) {
  rows.forEach((entry, index) => {
    const [label, value, ratePercent] = entry;
    const row = sheet.getRow(startRow + index);
    row.getCell(1).value = label;
    row.getCell(1).font = { bold: true };
    const valueCell = row.getCell(2);
    valueCell.value = value ?? "—";
    if (ratePercent != null) applyRateFill(valueCell, ratePercent);
  });
  return startRow + rows.length;
}

const HV_HEADER_FILL = "FF1365B0";
const HV_HEADER_FONT = "FFFFFFFF";
const HV_RATE_HIGH_FILL = "FFD9EBF8";
const HV_RATE_LOW_FILL = "FFFADADD";

function styleHeaderRow(sheet, rowNumber, columnCount) {
  const row = sheet.getRow(rowNumber);
  row.font = { bold: true, color: { argb: HV_HEADER_FONT } };
  row.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: HV_HEADER_FILL }
  };
  for (let col = 1; col <= columnCount; col += 1) {
    row.getCell(col).border = {
      bottom: { style: "thin", color: { argb: "FF9FC4E4" } }
    };
  }
}

function applyRateFill(cell, percent) {
  if (percent == null || Number.isNaN(Number(percent))) return;
  const value = Number(percent);
  if (value >= 70) {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: HV_RATE_HIGH_FILL }
    };
  } else if (value < 40) {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: HV_RATE_LOW_FILL }
    };
  }
}

function addBreakdownSection(sheet, title, questions, startRow) {
  sheet.getRow(startRow).getCell(1).value = title;
  sheet.getRow(startRow).getCell(1).font = { bold: true, size: 12 };
  let row = startRow + 1;
  const header = sheet.getRow(row);
  header.getCell(1).value = "Question #";
  header.getCell(2).value = "Format";
  header.getCell(3).value = "Question";
  header.getCell(4).value = "Attempted";
  header.getCell(5).value = "Item";
  header.getCell(6).value = "Count";
  header.getCell(7).value = "Percent";
  styleHeaderRow(sheet, row, 7);
  row += 1;

  for (const question of questions || []) {
    const options = question.options?.length
      ? question.options
      : [{ option_text: "—", count: 0, percent: 0 }];
    options.forEach((option, index) => {
      const dataRow = sheet.getRow(row);
      dataRow.getCell(1).value = index === 0 ? question.question_index : "";
      dataRow.getCell(2).value =
        index === 0 ? question.type_label || question.chart_type : "";
      dataRow.getCell(3).value = index === 0 ? question.question_text : "";
      dataRow.getCell(4).value =
        index === 0 ? Number(question.participants_attempted || 0) : "";
      dataRow.getCell(5).value = option.option_text;
      dataRow.getCell(6).value = option.count;
      const percentCell = dataRow.getCell(7);
      percentCell.value =
        option.percent != null ? `${option.percent}%` : "—";
      if (option.percent != null) applyRateFill(percentCell, option.percent);
      row += 1;
    });
  }
  return row + 1;
}

const RAW_RESPONSE_BASE_BEFORE_CONTACT = [
  "sessionId",
  "sessionTitle",
  "questionIndex",
  "questionType",
  "survey_sub_type",
  "questionText",
  "participant"
];

const RAW_RESPONSE_BASE_AFTER_CONTACT = ["response", "points", "Correct"];

const EMOJI_SUMMARY_COLUMNS = [
  "sessionId",
  "sessionTitle",
  "questionIndex",
  "questionText",
  "emoji_1",
  "emoji_2",
  "emoji_3",
  "emoji_4",
  "emoji_5",
  "count_1",
  "count_2",
  "count_3",
  "count_4",
  "count_5"
];

function buildRawResponseColumns({
  includeEmail = false,
  includeMobile = false,
  includeIp = false
} = {}) {
  const columns = [...RAW_RESPONSE_BASE_BEFORE_CONTACT];
  if (includeEmail) columns.push("Participant_email");
  if (includeMobile) columns.push("Participant_mobile");
  if (includeIp) columns.push("IP_address");
  columns.push(...RAW_RESPONSE_BASE_AFTER_CONTACT);
  return columns;
}

function sortParticipantSummaryRows(rows, { showScore = true } = {}) {
  return [...(rows || [])].sort((a, b) => {
    if (showScore) {
      const scoreDiff = Number(b.total_score || 0) - Number(a.total_score || 0);
      if (scoreDiff !== 0) return scoreDiff;
      const correctDiff = Number(b.correct_count || 0) - Number(a.correct_count || 0);
      if (correctDiff !== 0) return correctDiff;
    }
    const answeredDiff =
      Number(b.questions_answered || 0) - Number(a.questions_answered || 0);
    if (answeredDiff !== 0) return answeredDiff;
    const aTime =
      a.avg_response_time_ms != null
        ? Number(a.avg_response_time_ms)
        : Number.POSITIVE_INFINITY;
    const bTime =
      b.avg_response_time_ms != null
        ? Number(b.avg_response_time_ms)
        : Number.POSITIVE_INFINITY;
    if (aTime !== bTime) return aTime - bTime;
    return String(a.nickname || "").localeCompare(String(b.nickname || ""));
  });
}

function participantNickname(participant, participantId) {
  if (!participant) return `Participant ${participantId}`;
  const nickname = String(participant.nickname || "").trim();
  if (nickname) return nickname;
  const email = String(participant.email || "").trim();
  if (email) return email;
  if (participant.is_anonymous) return "Anonymous";
  return `Participant ${participantId}`;
}

async function loadQuestionsAndResponses(sessionId) {
  const numericSessionId = Number(sessionId);
  const [questions, responses] = await Promise.all([
    Question.findAll({
      where: { session_id: numericSessionId },
      include: [{ model: QuestionOption }],
      order: [
        ["display_order", "ASC"],
        ["question_id", "ASC"]
      ]
    }),
    Response.findAll({
      where: { session_id: numericSessionId },
      include: [
        {
          model: Participant,
          attributes: [
            "participant_id",
            "nickname",
            "email",
            "mobile",
            "ip_address",
            "is_anonymous"
          ]
        },
        { model: QuestionOption, attributes: ["option_id", "option_text"] }
      ],
      order: [["submitted_at", "ASC"]]
    })
  ]);
  return { questions, responses };
}

function buildRawResponseRows({
  sessionMeta,
  questions,
  responses,
  includeEmail,
  includeMobile,
  includeIp
}) {
  const questionOrder = new Map(
    questions.map((q, i) => [Number(q.question_id), i + 1])
  );
  const questionsById = new Map(
    questions.map((q) => [Number(q.question_id), q])
  );

  return responses.map((r) => {
    const q = questionsById.get(Number(r.question_id));
    const isSurvey = q?.question_type === "survey";
    const isEmojiReaction = q?.question_type === "emoji_reaction";
    const chartType = q ? getEffectiveQuestionType(q) : "";
    const optionText =
      r.QuestionOption?.option_text ||
      r.question_option?.option_text ||
      "";
    const responseText =
      optionText ||
      (r.rating_value != null ? String(r.rating_value) : "") ||
      r.text_response ||
      "";
    const participant = r.Participant || r.participant;

    const row = [
      sessionMeta.id,
      sessionMeta.title,
      String(questionOrder.get(Number(r.question_id)) ?? ""),
      apiQuestionTypeToUi(r.question?.question_type || q?.question_type),
      isSurvey ? q.survey_subtype || chartType : "",
      String(r.question?.question_text ?? q?.question_text ?? "").replaceAll(
        '"',
        '""'
      ),
      participantNickname(participant, r.participant_id)
    ];
    if (includeEmail) row.push(String(participant?.email || "").trim());
    if (includeMobile) row.push(String(participant?.mobile || "").trim());
    if (includeIp) row.push(String(participant?.ip_address || "").trim());
    row.push(
      responseText,
      isSurvey || isEmojiReaction ? "" : String(r.points_earned ?? 0),
      isSurvey || isEmojiReaction
        ? ""
        : r.is_correct == null
          ? ""
          : r.is_correct
            ? "Yes"
            : "No"
    );
    return row;
  });
}

function buildEmojiSummaryRows({ sessionMeta, questions, responses }) {
  const rows = [];
  const emojiQuestions = (questions || []).filter(
    (q) => q.question_type === "emoji_reaction"
  );

  for (const question of emojiQuestions) {
    const options = (
      question.QuestionOptions ||
      question.question_options ||
      []
    )
      .map((option) => ({
        option_id: option.option_id,
        option_text: option.option_text || "—",
        display_order: option.display_order
      }))
      .sort(
        (a, b) => Number(a.display_order ?? 0) - Number(b.display_order ?? 0)
      );

    const questionResponses = (responses || []).filter(
      (row) => Number(row.question_id) === Number(question.question_id)
    );
    const counts = new Map();
    for (const row of questionResponses) {
      if (row.option_id == null) continue;
      const key = String(row.option_id);
      counts.set(key, (counts.get(key) || 0) + 1);
    }

    const emojiRows = options.map((option) => ({
      emoji: option.option_text,
      count: counts.get(String(option.option_id)) || 0
    }));

    const emojiCols = Array.from(
      { length: 5 },
      (_, index) => emojiRows[index]?.emoji ?? ""
    );
    const countCols = Array.from({ length: 5 }, (_, index) =>
      String(emojiRows[index]?.count ?? 0)
    );

    rows.push([
      sessionMeta.id,
      sessionMeta.title,
      String(question.display_order ?? ""),
      String(question.question_text || "").replaceAll('"', '""'),
      ...emojiCols,
      ...countCols
    ]);
  }

  return rows;
}

/**
 * @returns {Promise<{ buffer: Buffer, filename: string, summaryReport: object }>}
 */
async function buildCombinedSessionReportExcel(sessionId) {
  const numericId = Number(sessionId);
  const [[summaryReport, participantsReport], { questions, responses }, localeCtx] =
    await Promise.all([
      getSessionReports(numericId),
      loadQuestionsAndResponses(numericId),
      resolveReportLocaleContext(numericId)
    ]);

  if (!summaryReport?.session) {
    throw new Error("Report data is missing");
  }

  const joinType =
    summaryReport.session.join_type ||
    participantsReport?.session?.join_type ||
    null;
  const { includeEmail, includeMobile, includeIp } = joinTypeContactFields(joinType);

  const isPollOrSurveySession =
    questions.length > 0 &&
    questions.every(
      (q) => q.question_type === "poll" || q.question_type === "survey"
    );
  const showScore = !isPollOrSurveySession;

  const sessionMeta = {
    id: summaryReport.session.session_id,
    title: summaryReport.session.title
  };

  let rawResponseRows = buildRawResponseRows({
    sessionMeta,
    questions,
    responses,
    includeEmail,
    includeMobile,
    includeIp
  });

  if (!rawResponseRows.length) {
    rawResponseRows = questions.map((q, index) => {
      const row = [
        sessionMeta.id,
        sessionMeta.title,
        String(index + 1),
        apiQuestionTypeToUi(q.question_type),
        q.question_type === "survey" ? q.survey_subtype || "" : "",
        String(q.question_text || "").replaceAll('"', '""'),
        ""
      ];
      if (includeEmail) row.push("");
      if (includeMobile) row.push("");
      if (includeIp) row.push("");
      row.push("", "", "");
      return row;
    });
  }

  const emojiSummaryRows = buildEmojiSummaryRows({
    sessionMeta,
    questions,
    responses
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Quiz System";
  workbook.created = new Date();

  const summarySheet = workbook.addWorksheet("Summary");
  summarySheet.columns = [
    { width: 28 },
    { width: 24 },
    { width: 28 },
    { width: 18 },
    { width: 18 },
    { width: 14 },
    { width: 12 },
    { width: 22 }
  ];

  let nextRow = addKeyValueRows(summarySheet, [
    ["Session title", summaryReport.session.title],
    ["Host", summaryReport.session.host_name],
    ["Department", summaryReport.session.department_name],
    ["Date", formatDateTime(summaryReport.session.date, localeCtx)],
    ["Duration", summaryReport.session.duration_label],
    ["Status", summaryReport.session.status],
    ["Total joined", summaryReport.summary.total_joined],
    ["Total responded", summaryReport.summary.total_responded],
    [
      "Avg engagement rate",
      `${summaryReport.summary.avg_engagement_rate_percent}%`,
      summaryReport.summary.avg_engagement_rate_percent
    ],
    ["Questions activated", summaryReport.summary.total_questions_activated]
  ]);

  if (summaryReport.quiz_stats?.has_quiz_mode) {
    nextRow = addKeyValueRows(
      summarySheet,
      [
        ["Top score", summaryReport.quiz_stats.top_score],
        ["Average score", summaryReport.quiz_stats.avg_score]
      ],
      nextRow + 1
    );
  }

  nextRow += 2;
  summarySheet.getRow(nextRow).getCell(1).value = "Participant Summary";
  summarySheet.getRow(nextRow).getCell(1).font = { bold: true, size: 12 };
  nextRow += 1;

  const participantColumns = ["Rank", "Nickname"];
  if (includeEmail) participantColumns.push("Email");
  if (includeMobile) participantColumns.push("Mobile");
  if (includeIp) participantColumns.push("IP address");
  if (showScore) {
    participantColumns.push(
      "Questions answered",
      "Correct count",
      "Total score",
      "Avg response time"
    );
  } else {
    participantColumns.push("Questions answered", "Avg response time");
  }
  const participantHeader = summarySheet.getRow(nextRow);
  participantColumns.forEach((label, index) => {
    participantHeader.getCell(index + 1).value = label;
  });
  styleHeaderRow(summarySheet, nextRow, participantColumns.length);
  nextRow += 1;

  const participantRows = sortParticipantSummaryRows(
    participantsReport?.summary_rows ||
      (summaryReport.participant_summaries || []).map((row) => ({
        nickname: row.nickname,
        email: row.email || "",
        mobile: row.mobile || "",
        ip_address: row.ip_address || "",
        questions_answered: row.responses_submitted,
        correct_count: null,
        total_score: row.score,
        avg_response_time_ms: null
      })),
    { showScore }
  );

  participantRows.forEach((row, index) => {
    const avgTimeLabel = formatQuizSubmitTimeParticipant(row.avg_response_time_ms);
    const dataRow = summarySheet.getRow(nextRow);
    const values = [index + 1, row.nickname];
    if (includeEmail) values.push(row.email || "");
    if (includeMobile) values.push(row.mobile || "");
    if (includeIp) values.push(row.ip_address || "");
    if (showScore) {
      values.push(
        row.questions_answered,
        row.correct_count ?? "—",
        row.total_score ?? "—",
        avgTimeLabel
      );
    } else {
      values.push(row.questions_answered, avgTimeLabel);
    }
    values.forEach((value, colIndex) => {
      dataRow.getCell(colIndex + 1).value = value;
    });
    nextRow += 1;
  });

  nextRow += 2;
  summarySheet.getRow(nextRow).getCell(1).value = "Response timeline";
  summarySheet.getRow(nextRow).getCell(1).font = { bold: true, size: 12 };
  nextRow += 1;

  const timelineHeader = summarySheet.getRow(nextRow);
  timelineHeader.getCell(1).value = "Time bucket";
  timelineHeader.getCell(2).value = "Responses";
  styleHeaderRow(summarySheet, nextRow, 2);
  nextRow += 1;

  for (const bucket of summaryReport.response_timeline || []) {
    const row = summarySheet.getRow(nextRow);
    row.getCell(1).value = bucket.bucket_label;
    row.getCell(2).value = bucket.count;
    nextRow += 1;
  }

  const questionBreakdowns = [
    ...(summaryReport.survey_question_breakdowns || []),
    ...(summaryReport.standalone_question_breakdowns || [])
  ].sort(
    (a, b) => Number(a.question_index || 0) - Number(b.question_index || 0)
  );

  const questionSheet = workbook.addWorksheet("Question Summary");
  questionSheet.columns = [
    { width: 10 },
    { width: 18 },
    { width: 42 },
    { width: 12 },
    { width: 28 },
    { width: 10 },
    { width: 10 }
  ];
  addBreakdownSection(questionSheet, "Question Summary", questionBreakdowns, 1);

  const rawResponseColumns = buildRawResponseColumns({
    includeEmail,
    includeMobile,
    includeIp
  });
  const rawSheet = workbook.addWorksheet("Responses");
  rawSheet.columns = rawResponseColumns.map((header) => ({
    width:
      header === "questionText" || header === "response"
        ? 42
        : header === "sessionTitle" ||
            header === "Participant_email" ||
            header === "IP_address"
          ? 28
          : 16
  }));
  const rawHeader = rawSheet.addRow(rawResponseColumns);
  styleHeaderRow(rawSheet, rawHeader.number, rawResponseColumns.length);

  for (const row of rawResponseRows) {
    rawSheet.addRow(row);
  }

  if (emojiSummaryRows.length) {
    rawSheet.addRow([]);
    const emojiHeader = rawSheet.addRow(EMOJI_SUMMARY_COLUMNS);
    styleHeaderRow(rawSheet, emojiHeader.number, EMOJI_SUMMARY_COLUMNS.length);
    for (const row of emojiSummaryRows) {
      rawSheet.addRow(row);
    }
  }

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const filename = `session-${summaryReport.session.session_id}-report.xlsx`;

  return { buffer, filename, summaryReport };
}

module.exports = {
  buildCombinedSessionReportExcel
};
