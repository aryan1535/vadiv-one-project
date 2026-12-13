// Run automation rules once (low stock, agreement expiry, overdue POs, targets, follow-ups, dues).
// Usage: npm run daily-checks   — schedule daily with Windows Task Scheduler or cron.
import { runDailyChecks } from "../src/server/services/automation";
import { db } from "../src/server/db";

runDailyChecks()
  .then((r) => { for (const x of r) console.log(`• ${x.rule}: ${x.result}`); })
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$disconnect());
