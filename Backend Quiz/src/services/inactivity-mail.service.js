const { Op } = require("sequelize");
const { sequelize } = require("../config/database");
const { User, JobRun } = require("../models");
const { sendInactivityEmail } = require("./email.service");
const { logCaughtError } = require("./error-log.service");

const INACTIVITY_MAIL_JOB = JobRun.INACTIVITY_MAIL_JOB;
/** Days without login before sending a "we miss you" email. */
const INACTIVITY_DAYS = 20;

function inactivityCutoff(now = new Date()) {
  const cutoff = new Date(now);
  cutoff.setUTCDate(cutoff.getUTCDate() - INACTIVITY_DAYS);
  return cutoff;
}

function inactivityAnchor(user) {
  return user.last_login_at || user.created_at || null;
}

function inactivityRunKey({ userId, anchor }) {
  const ms = anchor ? new Date(anchor).getTime() : 0;
  return `${userId}:${ms}`.slice(0, 40);
}

async function alreadySentInactivityMail(runKey) {
  const existing = await JobRun.findOne({
    where: { job_name: INACTIVITY_MAIL_JOB, run_key: runKey }
  });
  return Boolean(existing);
}

async function markInactivityMailSent(runKey) {
  await JobRun.create({
    job_name: INACTIVITY_MAIL_JOB,
    run_key: runKey,
    ran_at: new Date()
  });
}

/**
 * Email active accounts that have not logged in for INACTIVITY_DAYS.
 * One email per inactivity stretch (keyed by userId + last_login_at/created_at).
 */
async function sendInactivityMailsIfDue(now = new Date()) {
  const cutoff = inactivityCutoff(now);
  const summary = {
    cutoff: cutoff.toISOString(),
    checked: 0,
    sent: 0,
    skipped: 0,
    errors: 0
  };

  const users = await User.findAll({
    where: {
      is_active: true,
      email: { [Op.and]: [{ [Op.ne]: null }, { [Op.ne]: "" }] },
      [Op.and]: [
        sequelize.where(
          sequelize.fn(
            "COALESCE",
            sequelize.col("last_login_at"),
            sequelize.col("created_at")
          ),
          { [Op.lte]: cutoff }
        )
      ]
    },
    attributes: ["user_id", "email", "full_name", "last_login_at", "created_at"]
  });

  summary.checked = users.length;

  for (const user of users) {
    const email = String(user.email || "").trim();
    if (!email) {
      summary.skipped += 1;
      continue;
    }

    const anchor = inactivityAnchor(user);
    const runKey = inactivityRunKey({ userId: user.user_id, anchor });

    try {
      if (await alreadySentInactivityMail(runKey)) {
        summary.skipped += 1;
        continue;
      }

      await sendInactivityEmail({
        to: email,
        fullName: user.full_name,
        inactiveDays: INACTIVITY_DAYS
      });
      await markInactivityMailSent(runKey);
      summary.sent += 1;
    } catch (err) {
      summary.errors += 1;
      console.warn(
        `[inactivity-mail] failed for user ${user.user_id}:`,
        err.message
      );
      logCaughtError(err, {
        code: "inactivity_mail_send",
        message: `inactivity mail failed for user ${user.user_id}`
      });
    }
  }

  return summary;
}

module.exports = {
  INACTIVITY_DAYS,
  sendInactivityMailsIfDue,
  inactivityCutoff,
  inactivityRunKey
};
