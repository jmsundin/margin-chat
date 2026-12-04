-- Roadmaps in the shared public topic graph (thread "Make Public map work like My notes").
-- A public roadmap is an ordered course through public topics: stages in order, each
-- with its lessons (topic ids). Everyone sees every roadmap made in Public. Roadmaps
-- never record who made them. A lesson AI writes for a topic is kept once and shared,
-- like an expansion; a topic's short summary from Wikipedia is kept beside it.

create table if not exists marginchat_public_graph_roadmaps (
  id uuid primary key,
  title text not null check (char_length(title) between 1 and 120),
  made_by text not null check (made_by in ('picked', 'ai')),
  stages jsonb not null,
  step_count smallint not null check (step_count between 1 and 60),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists marginchat_public_graph_roadmaps_recent
  on marginchat_public_graph_roadmaps (created_at desc);

create table if not exists marginchat_public_graph_lessons (
  node_id uuid primary key references marginchat_public_graph_nodes(id) on delete cascade,
  summary text not null default '' check (char_length(summary) <= 1200),
  body text not null default '' check (char_length(body) <= 20000),
  updated_at timestamptz not null default now()
);
