// Adds any chart-of-accounts entries missing from the database (safe to run any time; never deletes).
import { db } from "../src/server/db";
import { CHART_OF_ACCOUNTS } from "../src/server/services/ledger";

(async () => {
  let added = 0;
  for (const a of CHART_OF_ACCOUNTS) {
    const exists = await db.account.findUnique({ where: { code: a.code } });
    if (!exists) { await db.account.create({ data: a }); added++; console.log(`added ${a.code} ${a.name}`); }
  }
  console.log(`${added} account(s) added`);
  await db.$disconnect();
})();
