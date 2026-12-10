const cron = require("node-cron");
const { sendInactivityMailsIfDue } = require("./inactivity-mail.service");
const { logError } = require("./error-log.service");

/** Default: every day at 10:00 Asia/Kolkata. */
const DEFAULT_CRON = "0 10 * * *";
const DEFAULT_TZ = "Asia/Kolkata";

let scheduledTask = null;

function isInactivityMailEnabled() {
  const raw = process.env.INACTIVITY_MAIL_ENABLED;
  if (raw == null || raw === "") return true;
  return !["0", "false", "no", "off"].includes(String(raw).trim().toLowerCase());
}

async function runInactivityMailTick(label = "scheduled") {
  if (!isInactivityMailEnabled()) {
    console.log(`[inactivity-mail] ${label}: skipped (INACTIVITY_MAIL_ENABLED=false)`);
    return { skipped: "disabled" };
  }

  try {
    const result = await sendInactivityMailsIfDue();
    console.log(
      `[inactivity-mail] ${label}: checked=${result.checked} sent=${result.sent} skipped=${result.skipped} errors=${result.errors}`
    );
    return result;
  } catch (err) {
    console.warn(`[inactivity-mail] ${label} run failed:`, err.message);
    logError({
      level: "error",
      source: "scheduler",
      message: `inactivity-mail ${label} failed: ${err.message}`,
      stack: err.stack,
      code: "inactivity_mail"
    });
    throw err;
  }
}

function startInactivityMailScheduler() {
  if (scheduledTask) return;

  if (!isInactivityMailEnabled()) {
    console.log("[inactivity-mail] Scheduler not started (INACTIVITY_MAIL_ENABLED=false)");
    return;
  }

  const expression = process.env.INACTIVITY_MAIL_CRON || DEFAULT_CRON;
  const timezone = process.env.INACTIVITY_MAIL_TZ || DEFAULT_TZ;

  if (!cron.validate(expression)) {
    console.warn(
      `[inactivity-mail] Invalid INACTIVITY_MAIL_CRON "${expression}"; scheduler not started`
    );
    return;
  }

  scheduledTask = cron.schedule(
    expression,
    () => {
      runInactivityMailTick("cron").catch(() => {});
    },
    { timezone }
  );

  console.log(
    `[inactivity-mail] Scheduler started (cron "${expression}", tz ${timezone})`
  );
}

function stopInactivityMailScheduler() {
  if (!scheduledTask) return;
  scheduledTask.stop();
  scheduledTask = null;
}

module.exports = {
  startInactivityMailScheduler,
  stopInactivityMailScheduler,
  runInactivityMailTick,
  isInactivityMailEnabled
};
