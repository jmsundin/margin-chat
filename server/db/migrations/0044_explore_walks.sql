-- Walks through Wikipedia made in Explore (thread "Build the AI Wikipedia walk in
-- the map"). A walk is a tree of articles found by following links from one
-- starting article, with the links between them. It is kept on the account so
-- every device can open it again, and it is never part of the vault: nothing
-- here is a document, and deleting a walk touches no note.
-- One row per saved walk. `summary` is the few facts the list of walks shows;
-- `walk` is the map itself as the client keeps it. Both are private to the owner.

create table if not exists marginchat_explore_walks (
  id uuid primary key,
  user_id text not null references marginchat_users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  summary jsonb not null default '{}'::jsonb,
  walk jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists marginchat_explore_walks_user_idx
  on marginchat_explore_walks (user_id, updated_at desc);
