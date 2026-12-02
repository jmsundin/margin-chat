-- The shared public topic graph (thread "Build a shared public topic graph").
-- One graph that everyone grows: when anyone expands a topic from Wikipedia,
-- Wikidata or AI, its children are saved here and every later visitor sees them.
-- Nodes and edges never record who added them. Each topic and source is expanded
-- once; later visitors read the stored children. Labels come only from Wikipedia,
-- Wikidata or the server's own AI call, never from what a visitor typed.
-- A person's own trail through the graph is private to them.

create table if not exists marginchat_public_graph_nodes (
  id uuid primary key,
  topic_key text not null unique check (char_length(topic_key) between 3 and 220),
  wikidata_id text check (wikidata_id ~ '^Q[1-9][0-9]*$'),
  label text not null check (char_length(label) between 1 and 200),
  description text not null default '' check (char_length(description) <= 500),
  source text not null check (source in ('wikipedia', 'wikidata', 'ai')),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists marginchat_public_graph_edges (
  parent_id uuid not null references marginchat_public_graph_nodes(id) on delete cascade,
  child_id uuid not null references marginchat_public_graph_nodes(id) on delete cascade,
  source text not null check (source in ('wikipedia', 'wikidata', 'ai')),
  relation text not null default '' check (char_length(relation) <= 80),
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  primary key (parent_id, source, child_id),
  check (parent_id <> child_id)
);

create index if not exists marginchat_public_graph_edges_child
  on marginchat_public_graph_edges (child_id);

create table if not exists marginchat_public_graph_expansions (
  node_id uuid not null references marginchat_public_graph_nodes(id) on delete cascade,
  source text not null check (source in ('wikipedia', 'wikidata', 'ai')),
  created_at timestamptz not null default now(),
  primary key (node_id, source)
);

create table if not exists marginchat_public_graph_trail (
  id bigserial primary key,
  user_id text not null references marginchat_users(id) on delete cascade,
  node_id uuid not null references marginchat_public_graph_nodes(id) on delete cascade,
  action text not null check (action in ('open', 'expand', 'save')),
  source text check (source in ('wikipedia', 'wikidata', 'ai')),
  visited_at timestamptz not null default now()
);

create index if not exists marginchat_public_graph_trail_recent
  on marginchat_public_graph_trail (user_id, visited_at desc);
