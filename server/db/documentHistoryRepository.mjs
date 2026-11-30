/** Newest first, at most `limit`, as document id → milliseconds since 1970. */
export async function readDocumentHistory(client, { userId, limit }) {
  const result = await client.query(
    `select document_id, (extract(epoch from viewed_at) * 1000)::float8 as at
       from marginchat_document_history where user_id = $1 order by viewed_at desc, document_id limit $2`,
    [userId, limit],
  );
  return Object.fromEntries(result.rows.map((row) => [row.document_id, Math.round(Number(row.at))]));
}

/**
 * Moves each document's time forward to the one sent, never back, in one statement, so
 * two devices sending at once both end with the later time. Then drops what is beyond
 * the newest `keep`, so the history stays small.
 */
export async function recordDocumentHistory(client, { userId, viewed, keep }) {
  const entries = Object.entries(viewed);
  if (entries.length) {
    await client.query(
      `insert into marginchat_document_history (user_id, document_id, viewed_at)
       select $1, item.id, to_timestamp(item.at / 1000.0) from unnest($2::text[], $3::float8[]) as item(id, at)
       on conflict (user_id, document_id) do update
         set viewed_at = greatest(marginchat_document_history.viewed_at, excluded.viewed_at)`,
      [userId, entries.map(([id]) => id), entries.map(([, at]) => at)],
    );
  }
  await client.query(
    `delete from marginchat_document_history where user_id = $1 and document_id not in (
       select document_id from marginchat_document_history where user_id = $1 order by viewed_at desc, document_id limit $2)`,
    [userId, keep],
  );
}
