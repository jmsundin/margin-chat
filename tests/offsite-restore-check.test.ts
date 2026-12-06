import { expect, test } from "bun:test";
import { backupTime, checkDatabaseBackup, formatReport, latestDatabaseDump, runRestoreCheck } from "../scripts/offsite-restore-check.mjs";

const env = {
  OFFSITE_BACKUP_S3_ENDPOINT: "https://account.r2.cloudflarestorage.com",
  OFFSITE_BACKUP_S3_BUCKET: "backups",
  OFFSITE_BACKUP_S3_ACCESS_KEY_ID: "key",
  OFFSITE_BACKUP_S3_SECRET_ACCESS_KEY: "secret",
  RESTORE_CHECK_DATABASE_URL: "postgresql://check:check@127.0.0.1:5432/restore_check",
};

function fakeBucket(names: string[]) {
  return {
    async list({ prefix }: { prefix: string }) {
      return { blobs: names.filter((name) => name.startsWith(prefix)).map((pathname) => ({ pathname })), folders: [], hasMore: false };
    },
    async get(pathname: string) { return names.includes(pathname) ? { statusCode: 200, stream: new Response("PGDMP").body } : null; },
  };
}

const toc = "; Archive\n3; 0 0 TABLE DATA public marginchat_users jon\n4; 0 0 TABLE DATA public marginchat_chats jon\n";
const now = () => new Date("2026-12-06T12:00:00Z");

function commands({ tables = "public.marginchat_users\npublic.marginchat_chats\n", users = "3" } = {}) {
  const calls: string[][] = [];
  return { calls, async runCommand(command: string, args: string[]) {
    calls.push([command, ...args]);
    if (command === "pg_restore") return args[0] === "--list" ? toc : "";
    const sql = args.at(-1)!;
    return sql.includes("pg_tables") ? tables : users;
  } };
}

test("reads backup times from their names", () => {
  expect(backupTime("postgres/20261206072300.dump")?.toISOString()).toBe("2026-12-06T07:23:00.000Z");
  expect(backupTime("20261205072300-daily")?.toISOString()).toBe("2026-12-05T07:23:00.000Z");
  expect(backupTime("nothing")).toBeNull();
});

test("picks the newest daily dump, ignoring monthly copies", async () => {
  expect(await latestDatabaseDump(fakeBucket(["postgres/20261204072300.dump", "postgres/20261206072300.dump", "postgres-monthly/202612.dump"]))).toBe("postgres/20261206072300.dump");
});

test("restores the newest dump into the scratch database and checks tables and rows", async () => {
  const run = commands();
  const result = await checkDatabaseBackup({ env, bucket: fakeBucket(["postgres/20261206072300.dump"]), runCommand: run.runCommand, now });
  expect(result).toMatchObject({ pathname: "postgres/20261206072300.dump", tables: 2, rows: { marginchat_users: 3 } });
  const restore = run.calls.find(([command, first]) => command === "pg_restore" && first !== "--list")!;
  expect(restore).toContain("--exit-on-error");
  expect(restore).toContain(`--dbname=${env.RESTORE_CHECK_DATABASE_URL}`);
});

test("fails on a stale dump, a missing table or an empty users table", async () => {
  const stale = fakeBucket(["postgres/20261203072300.dump"]);
  await expect(checkDatabaseBackup({ env, bucket: stale, runCommand: commands().runCommand, now })).rejects.toThrow("hours old");
  const fresh = fakeBucket(["postgres/20261206072300.dump"]);
  await expect(checkDatabaseBackup({ env, bucket: fresh, runCommand: commands({ tables: "public.marginchat_users\n" }).runCommand, now })).rejects.toThrow("missing 1 of 2 tables");
  await expect(checkDatabaseBackup({ env, bucket: fresh, runCommand: commands({ users: "0" }).runCommand, now })).rejects.toThrow("marginchat_users table is empty");
  await expect(checkDatabaseBackup({ env: { ...env, RESTORE_CHECK_DATABASE_URL: "" }, bucket: fresh, runCommand: commands().runCommand, now })).rejects.toThrow("RESTORE_CHECK_DATABASE_URL");
});

test("one failing check never hides the other, and the report never shows a connection string", async () => {
  const run = commands();
  const failing = async (command: string, args: string[]) => {
    if (command === "pg_restore" && args[0] !== "--list") throw new Error("pg_restore failed: could not connect to postgresql://check:check@127.0.0.1/x");
    return run.runCommand(command, args);
  };
  const report = await runRestoreCheck({ env, bucket: fakeBucket(["postgres/20261206072300.dump"]) as any, runCommand: failing, now });
  expect(report.database.ok).toBe(false);
  expect(report.database.error).not.toContain("check:check");
  expect(report.vault).toMatchObject({ ok: false, error: "The off-site bucket has no complete vault backup yet." });
  expect(formatReport(report)).toContain("❌ **Documents (vault)**");
});
