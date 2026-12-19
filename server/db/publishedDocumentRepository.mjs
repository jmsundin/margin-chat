/** The link a document is published at, or null. */
export async function readPublishedDocumentByOwner(client, { userId, documentId }) {
  const result = await client.query(
    "select token, created_at from marginchat_published_documents where user_id = $1 and document_id = $2",
    [userId, documentId],
  );
  return result.rows[0] ? { token: result.rows[0].token, createdAt: new Date(result.rows[0].created_at).toISOString() } : null;
}

/** Whose document a link opens, or null when it was never made or publishing stopped. */
export async function readPublishedDocument(client, { token }) {
  const result = await client.query(
    "select user_id, document_id from marginchat_published_documents where token = $1",
    [token],
  );
  return result.rows[0] ? { userId: result.rows[0].user_id, documentId: result.rows[0].document_id } : null;
}

/** Publishes with `token`, or keeps the link the document already has. Returns the link's token. */
export async function publishDocument(client, { userId, documentId, token }) {
  await client.query(
    `insert into marginchat_published_documents (token, user_id, document_id) values ($1, $2, $3)
     on conflict (user_id, document_id) do nothing`,
    [token, userId, documentId],
  );
  return (await readPublishedDocumentByOwner(client, { userId, documentId }))?.token ?? null;
}

export async function unpublishDocument(client, { userId, documentId }) {
  await client.query("delete from marginchat_published_documents where user_id = $1 and document_id = $2", [userId, documentId]);
}
