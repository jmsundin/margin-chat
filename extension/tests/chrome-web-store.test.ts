import { describe, expect, test } from "bun:test";
import { createVerify, generateKeyPairSync } from "node:crypto";
// @ts-expect-error plain .mjs script without types
import { publishToStore, serviceAccountAssertion } from "../scripts/chrome-web-store.mjs";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const key = { client_email: "ci@example.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) };

function fakeStore(responses: Record<string, unknown[]>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const kind = url.includes(":upload") ? "upload" : url.includes(":publish") ? "publish" : "status";
    const body = responses[kind]?.shift() ?? {};
    return new Response(JSON.stringify(body), { status: 200 });
  };
  return { calls, fetchImpl };
}

const base = { zip: new Uint8Array([1, 2, 3]), token: "t", publisherId: "pub", extensionId: "ext", sleep: async () => {}, log: () => {} };

describe("Chrome Web Store publishing", () => {
  test("signs a service account assertion for the store scope", () => {
    const jwt = serviceAccountAssertion(key, 1000);
    const [header, claims, signature] = jwt.split(".");
    const payload = JSON.parse(Buffer.from(claims, "base64url").toString());
    expect(payload).toMatchObject({ iss: key.client_email, scope: "https://www.googleapis.com/auth/chromewebstore", iat: 1000, exp: 4600 });
    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${header}.${claims}`);
    expect(verifier.verify(publicKey, Buffer.from(signature, "base64url"))).toBe(true);
  });

  test("uploads, waits for processing and submits for review", async () => {
    const store = fakeStore({
      status: [{}, { lastAsyncUploadState: "SUCCEEDED" }],
      upload: [{ uploadState: "IN_PROGRESS", crxVersion: "0.3.0.7" }],
      publish: [{ state: "PENDING_REVIEW" }],
    });
    const outcome = await publishToStore({ ...base, fetchImpl: store.fetchImpl, publishType: "STAGED_PUBLISH" });
    expect(outcome).toMatchObject({ result: "submitted", version: "0.3.0.7" });
    expect(store.calls.map((call) => call.url.split(":").pop())).toEqual(["fetchStatus", "upload", "fetchStatus", "publish"]);
    expect(store.calls[1].url).toBe("https://chromewebstore.googleapis.com/upload/v2/publishers/pub/items/ext:upload");
    expect(JSON.parse(String(store.calls[3].init?.body))).toEqual({ publishType: "STAGED_PUBLISH" });
  });

  test("skips while an earlier version is still in review", async () => {
    const store = fakeStore({ status: [{ submittedItemRevisionStatus: { state: "PENDING_REVIEW" } }] });
    const outcome = await publishToStore({ ...base, fetchImpl: store.fetchImpl });
    expect(outcome.result).toBe("skipped");
    expect(store.calls).toHaveLength(1);
  });

  test("fails when the upload is rejected", async () => {
    const store = fakeStore({ status: [{}], upload: [{ uploadState: "FAILED" }] });
    await expect(publishToStore({ ...base, fetchImpl: store.fetchImpl })).rejects.toThrow("Upload did not finish");
  });
});
