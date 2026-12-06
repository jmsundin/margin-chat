#!/usr/bin/env bun
// Weekly restore check: proves the off-site backups are recent and can actually be
// restored, instead of trusting that a daily upload succeeded. See docs/offsite-backups.md.
//
//   bun scripts/offsite-restore-check.mjs
//
// Needs the OFFSITE_BACKUP_S3_* settings and RESTORE_CHECK_DATABASE_URL, an EMPTY
// throwaway Postgres database (the workflow starts one for each run). It never
// connects to production.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createS3BlobSdk } from "./backup/s3BlobSdk.mjs";
import { latestOffsiteBackup, offsiteConfig, restoreOffsiteBackup } from "./offsite-backup.mjs";
import { DAILY_PREFIX } from "./offsite-postgres-backup.mjs";

export const RESTORE_DATABASE_SETTING = "RESTORE_CHECK_DATABASE_URL";
/** A daily backup older than this means the daily job stopped or keeps failing. */
export const MAX_BACKUP_AGE_HOURS = 36;
/** Tables that must have rows after a restore: an empty one means the dump lost data. */
export const TABLES_WITH_ROWS = ["marginchat_users"];

const hidden = (text) => text.replace(/postgres(?:ql)?:\/\/\S+/gu, "<database url>");

async function run(command, args, env) {
  const child = Bun.spawn([command, ...args], { env, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) throw new Error(`${command} failed (exit ${code}): ${hidden(stderr).trim().slice(0, 2000)}`);
  return stdout;
}

/** When a backup was made, from the timestamp at the start of its name (yyyymmddhhmmss). */
export function backupTime(name) {
  const match = /(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/u.exec(name ?? "");
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  return new Date(Date.UTC(+year, month - 1, +day, +hour, +minute, +second));
}

function ageHours(name, now) {
  const time = backupTime(name);
  return time ? (now().getTime() - time.getTime()) / 3_600_000 : Infinity;
}

/** The newest daily database dump in the bucket, or null. */
export async function latestDatabaseDump(bucket) {
  let newest = null;
  let cursor;
  do {
    const page = await bucket.list({ prefix: DAILY_PREFIX, cursor });
    for (const blob of page.blobs) if (blob.pathname.endsWith(".dump") && (!newest || blob.pathname > newest)) newest = blob.pathname;
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return newest;
}

/** Restores the newest database dump into an empty database and checks what came back. */
export async function checkDatabaseBackup({ env = process.env, bucket, runCommand = run, now = () => new Date(), onProgress = () => undefined }) {
  const target = env[RESTORE_DATABASE_SETTING]?.trim();
  if (!target) throw new Error(`Add ${RESTORE_DATABASE_SETTING}: an empty throwaway database to restore into.`);
  const pathname = await latestDatabaseDump(bucket);
  if (!pathname) throw new Error("The off-site bucket has no database dump yet.");
  const age = ageHours(pathname, now);
  if (age > MAX_BACKUP_AGE_HOURS) throw new Error(`The newest database dump, ${pathname}, is ${Math.round(age)} hours old: the daily backup has stopped.`);
  const record = await bucket.get(pathname);
  if (!record) throw new Error(`${pathname} vanished from the bucket while it was being checked.`);
  const directory = await mkdtemp(join(tmpdir(), "margin-chat-restore-"));
  const file = join(directory, "database.dump");
  try {
    await writeFile(file, Buffer.from(await new Response(record.stream).arrayBuffer()));
    const childEnv = { PATH: process.env.PATH ?? "", PGCONNECT_TIMEOUT: "30" };
    const contents = await runCommand("pg_restore", ["--list", file], childEnv);
    const dumped = new Set([...contents.matchAll(/ TABLE DATA (\S+) (\S+) /gu)].map(([, schema, table]) => `${schema}.${table}`));
    onProgress(`Restoring ${pathname} (${dumped.size} tables)…`);
    // --exit-on-error: a restore that only half works is a failed check, not a warning.
    await runCommand("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", "--single-transaction", `--dbname=${target}`, file], childEnv);
    const query = async (sql) => (await runCommand("psql", ["--no-psqlrc", "--tuples-only", "--no-align", "--set=ON_ERROR_STOP=1", `--dbname=${target}`, "--command", sql], childEnv)).trim();
    const restored = new Set((await query("select schemaname || '.' || tablename from pg_tables where schemaname not in ('pg_catalog', 'information_schema')")).split("\n").filter(Boolean));
    const missing = [...dumped].filter((table) => !restored.has(table));
    if (missing.length) throw new Error(`The restore is missing ${missing.length} of ${dumped.size} tables, such as ${missing.slice(0, 3).join(", ")}.`);
    const rows = {};
    for (const table of TABLES_WITH_ROWS) {
      rows[table] = Number(await query(`select count(*) from public.${table}`));
      if (!(rows[table] > 0)) throw new Error(`The restored ${table} table is empty.`);
    }
    return { pathname, ageHours: age, tables: dumped.size, rows };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Restores the newest vault backup into a scratch folder; the restore checks every file's size and SHA-256. */
export async function checkVaultBackup({ env = process.env, bucket, now = () => new Date(), onProgress = () => undefined }) {
  const backupId = await latestOffsiteBackup(bucket);
  if (!backupId) throw new Error("The off-site bucket has no complete vault backup yet.");
  const age = ageHours(backupId, now);
  if (age > MAX_BACKUP_AGE_HOURS) throw new Error(`The newest vault backup, ${backupId}, is ${Math.round(age)} hours old: the daily backup has stopped.`);
  const directory = await mkdtemp(join(tmpdir(), "margin-chat-vault-restore-"));
  try {
    const result = await restoreOffsiteBackup({ env, directory: join(directory, "vaults"), backupId, backupSdk: bucket, onProgress });
    return { backupId, ageHours: age, objectCount: result.objectCount, totalBytes: result.totalBytes };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Runs both checks; one failing never skips the other. */
export async function runRestoreCheck({ env = process.env, bucket, runCommand, now, onProgress = () => undefined } = {}) {
  const target = bucket ?? createS3BlobSdk(offsiteConfig(env));
  const report = {};
  for (const [name, check] of [["database", checkDatabaseBackup], ["vault", checkVaultBackup]]) {
    try { report[name] = { ok: true, ...await check({ env, bucket: target, runCommand, now, onProgress }) }; }
    catch (error) { report[name] = { ok: false, error: hidden(error instanceof Error ? error.message : String(error)) }; }
  }
  return report;
}

/** The report as Markdown, for the workflow run's summary page. */
export function formatReport(report) {
  const lines = ["## Backup restore check", ""];
  const database = report.database;
  lines.push(database.ok
    ? `- ✅ **Database**: restored \`${database.pathname}\` (${Math.round(database.ageHours)} h old), ${database.tables} tables, ${Object.entries(database.rows).map(([table, count]) => `${count} rows in ${table}`).join(", ")}.`
    : `- ❌ **Database**: ${database.error}`);
  const vault = report.vault;
  lines.push(vault.ok
    ? `- ✅ **Documents (vault)**: restored backup \`${vault.backupId}\` (${Math.round(vault.ageHours)} h old), ${vault.objectCount} files, ${(vault.totalBytes / 1024 / 1024).toFixed(1)} MB, every file checked.`
    : `- ❌ **Documents (vault)**: ${vault.error}`);
  return `${lines.join("\n")}\n`;
}

if (import.meta.main) {
  const report = await runRestoreCheck({ onProgress: (line) => console.log(line) });
  const markdown = formatReport(report);
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, markdown, { flag: "a" });
  if (!report.database.ok || !report.vault.ok) process.exit(1);
}
