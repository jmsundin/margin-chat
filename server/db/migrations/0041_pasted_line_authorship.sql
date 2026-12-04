-- Line authorship gains a "paste" author: text the member pasted from the
-- clipboard, which is not counted as their own writing. Only check constraints
-- widen and one counter column is added; no row is changed or removed, and
-- every row here can be rebuilt from the sidecars in cloud storage anyway.

alter table marginchat_line_authorship
  drop constraint if exists marginchat_line_authorship_author_type_check;
alter table marginchat_line_authorship
  add constraint marginchat_line_authorship_author_type_check
  check (author_type in ('human', 'ai', 'agent', 'import', 'paste', 'system', 'unknown'));

alter table marginchat_document_authorship
  add column if not exists paste_lines integer not null default 0;
