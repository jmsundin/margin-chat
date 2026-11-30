-- When the person last opened or worked in each document (thread "Match history across
-- all devices"). The sidebar's Recently viewed list, the search box's recent documents
-- and the path row's latest child read it, so a phone, the desktop app and the website
-- list documents in the same order. One row per document; a device only ever moves a
-- time forward, so two devices sending at once both keep the later time.

create table if not exists marginchat_document_history (
  user_id text not null references marginchat_users(id) on delete cascade,
  document_id text not null,
  viewed_at timestamptz not null,
  primary key (user_id, document_id)
);

create index if not exists marginchat_document_history_recent
  on marginchat_document_history (user_id, viewed_at desc);
