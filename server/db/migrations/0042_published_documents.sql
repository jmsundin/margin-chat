-- Documents published to a public link that anyone with it can read and edit
-- (thread "Publish a document anyone can edit"). One link per document: the
-- token is the whole secret, and stopping publishing deletes the row, so an
-- old link stops working at once and publishing again makes a new one.
-- The document itself stays in the owner's vault; edits made through the link
-- are saved there like any other change.

create table if not exists marginchat_published_documents (
  token text primary key,
  user_id text not null references marginchat_users(id) on delete cascade,
  document_id text not null,
  created_at timestamptz not null default now(),
  unique (user_id, document_id)
);

-- A save made through a published link is recorded with its own source, so
-- the document's history can say an edit came from someone with the link.
alter table marginchat_document_revisions
  drop constraint if exists marginchat_document_revisions_source_check;
alter table marginchat_document_revisions
  add constraint marginchat_document_revisions_source_check
  check (source in ('editor', 'ask-ai', 'agent-mode', 'mcp', 'import', 'capture', 'external-sync', 'system', 'backfill', 'link'));
