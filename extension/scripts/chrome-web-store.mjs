// Uploads a built extension zip to the Chrome Web Store and submits it for
// review, using the Chrome Web Store API v2 with a service account.
//
//   bun scripts/chrome-web-store.mjs <zip>
//
// Environment:
//   CWS_SERVICE_ACCOUNT_JSON  the service account's JSON key (added under
//                             Account in the Chrome Web Store dashboard)
//   CWS_PUBLISHER_ID          publisher ID from the dashboard
//   CWS_EXTENSION_ID          the store item's ID
//   CWS_PUBLISH_TYPE          DEFAULT_PUBLISH (go live once approved, the
//                             default) or STAGED_PUBLISH (wait in the
//                             dashboard for a manual Publish click)
//
// Writes `result=submitted|skipped` (and `reason`) to $GITHUB_OUTPUT when set.
import { createSign } from "node:crypto";
import { appendFile, readFile } from "node:fs/promises";
import { basename } from "node:path";

const API = "https://chromewebstore.googleapis.com";
const SCOPE = "https://www.googleapis.com/auth/chromewebstore";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

const base64url = (value) =>
  Buffer.from(value).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

/** Signed JWT that Google's token endpoint exchanges for an access token. */
export function serviceAccountAssertion(key, now = Math.floor(Date.now() / 1000)) {
  if (!key?.client_email || !key?.private_key)
    throw new Error("CWS_SERVICE_ACCOUNT_JSON must be a service account JSON key (client_email, private_key).");
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(
    JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: key.token_uri || TOKEN_URL, iat: now, exp: now + 3600 }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${base64url(signer.sign(key.private_key))}`;
}

async function json(response, what) {
  const text = await response.text();
  let body = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
  if (!response.ok) {
    const error = new Error(`${what} failed (${response.status}): ${body?.error?.message || text.slice(0, 500)}`);
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body;
}

export async function accessToken(key, { fetchImpl = fetch } = {}) {
  const response = await fetchImpl(key.token_uri || TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: serviceAccountAssertion(key),
    }),
  });
  const body = await json(response, "Getting an access token");
  if (!body.access_token) throw new Error("Google returned no access token.");
  return body.access_token;
}

/**
 * Upload + submit. Skips (does not fail) when a previous version is still in
 * review: the store keeps one submission at a time, and the next run sends
 * everything that landed meanwhile.
 */
export async function publishToStore({
  zip, zipName = "extension.zip", token, publisherId, extensionId,
  publishType = "DEFAULT_PUBLISH", fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = console.log,
}) {
  const item = `publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(extensionId)}`;
  const auth = { authorization: `Bearer ${token}` };
  const status = () =>
    fetchImpl(`${API}/v2/${item}:fetchStatus`, { headers: auth }).then((r) => json(r, "Reading the store status"));

  const before = await status();
  if (before.takenDown) throw new Error("The store has taken this extension down; see the developer dashboard.");
  const submitted = before.submittedItemRevisionStatus?.state;
  if (submitted === "PENDING_REVIEW")
    return { result: "skipped", reason: "A previous version is still in review; the next run submits this one." };

  const uploaded = await json(
    await fetchImpl(`${API}/upload/v2/${item}:upload`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/zip", "x-goog-upload-protocol": "raw", "x-goog-upload-file-name": zipName },
      body: zip,
    }),
    "Uploading the package",
  );
  let state = uploaded.uploadState;
  for (let attempt = 0; state === "IN_PROGRESS" && attempt < 30; attempt += 1) {
    await sleep(5000);
    state = (await status()).lastAsyncUploadState;
  }
  if (state !== "SUCCEEDED")
    throw new Error(`Upload did not finish (state ${state ?? "unknown"}): ${JSON.stringify(uploaded).slice(0, 500)}`);
  log(`Uploaded version ${uploaded.crxVersion ?? "(unknown)"}.`);

  const published = await json(
    await fetchImpl(`${API}/v2/${item}:publish`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ publishType }),
    }),
    "Submitting for review",
  );
  for (const warning of published.warningInfo?.warnings ?? []) log(`Store warning ${warning.reason}: ${warning.description}`);
  log(`Submitted for review; store state ${published.state ?? "unknown"}.`);
  return { result: "submitted", reason: `Store state ${published.state ?? "unknown"}`, version: uploaded.crxVersion };
}

async function main() {
  const zipPath = process.argv[2];
  if (!zipPath) throw new Error("Usage: bun scripts/chrome-web-store.mjs <zip>");
  const required = ["CWS_SERVICE_ACCOUNT_JSON", "CWS_PUBLISHER_ID", "CWS_EXTENSION_ID"];
  const missing = required.filter((name) => !process.env[name]?.trim());
  if (missing.length) throw new Error(`Missing ${missing.join(", ")}.`);
  const publishType = process.env.CWS_PUBLISH_TYPE?.trim() || "DEFAULT_PUBLISH";
  if (!["DEFAULT_PUBLISH", "STAGED_PUBLISH"].includes(publishType))
    throw new Error(`CWS_PUBLISH_TYPE must be DEFAULT_PUBLISH or STAGED_PUBLISH, not ${publishType}.`);
  const key = JSON.parse(process.env.CWS_SERVICE_ACCOUNT_JSON);
  const outcome = await publishToStore({
    zip: await readFile(zipPath),
    zipName: basename(zipPath),
    token: await accessToken(key),
    publisherId: process.env.CWS_PUBLISHER_ID.trim(),
    extensionId: process.env.CWS_EXTENSION_ID.trim(),
    publishType,
  });
  if (outcome.result === "skipped") console.log(`::notice::Chrome Web Store: ${outcome.reason}`);
  if (process.env.GITHUB_OUTPUT)
    await appendFile(process.env.GITHUB_OUTPUT, `result=${outcome.result}\nreason=${outcome.reason}\n`);
}

if (import.meta.main) await main();
