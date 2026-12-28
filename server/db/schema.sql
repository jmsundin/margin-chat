create extension if not exists vector;

do $$
begin
  if to_regclass('marginchat_users') is null
    and to_regclass('marginchat_user_accounts') is not null then
    alter table marginchat_user_accounts rename to marginchat_users;
  end if;

  if to_regclass('marginchat_app_sessions') is null
    and to_regclass('app_sessions') is not null then
    alter table app_sessions rename to marginchat_app_sessions;
  end if;

  if to_regclass('marginchat_conversations') is null
    and to_regclass('conversations') is not null then
    alter table conversations rename to marginchat_conversations;
  end if;

  if to_regclass('marginchat_messages') is null
    and to_regclass('messages') is not null then
    alter table messages rename to marginchat_messages;
  end if;

  if to_regclass('marginchat_branch_anchors') is null
    and to_regclass('branch_anchors') is not null then
    alter table branch_anchors rename to marginchat_branch_anchors;
  end if;
end
$$;

create table if not exists marginchat_users (
  id text primary key,
  email text not null unique,
  password_hash text not null,
  display_name text not null,
  role text not null default 'member',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Rebuildable content projection checkpoint. The Markdown vault and its cloud
-- manifest remain authoritative; this marker is committed with the indexes.
create table if not exists marginchat_vault_projections (
  user_id text primary key references marginchat_users(id) on delete cascade,
  vault_revision bigint not null check (vault_revision >= 0),
  projected_at timestamptz not null default now()
);

-- Capture storage is independent of whole-workspace replacement and deletion.
create table if not exists marginchat_capture_tokens (
  user_id text primary key references marginchat_users(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_used_at timestamptz
);

-- Each signed-in browser has an independent, capture-only session.
create table if not exists marginchat_extension_sessions (
  token_hash text primary key,
  user_id text not null references marginchat_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_used_at timestamptz
);

create index if not exists marginchat_extension_sessions_user_idx
  on marginchat_extension_sessions(user_id);

create table if not exists marginchat_captures (
  id text primary key,
  user_id text not null references marginchat_users(id) on delete cascade,
  client_capture_id text not null,
  payload jsonb not null,
  payload_hash text not null,
  created_at timestamptz(3) not null default now(),
  unique (user_id, client_capture_id)
);

create index if not exists marginchat_captures_inbox_idx
  on marginchat_captures(user_id, created_at desc, id desc);

create unique index if not exists marginchat_user_accounts_email_idx
  on marginchat_users (email);

alter table marginchat_users
  add column if not exists role text;

update marginchat_users
set role = 'member'
where role is null or role not in ('member', 'admin');

alter table marginchat_users
  alter column role set default 'member';

alter table marginchat_users
  alter column role set not null;

alter table marginchat_users
  drop constraint if exists marginchat_user_accounts_role_check;

alter table marginchat_users
  add constraint marginchat_user_accounts_role_check check (
    role in ('member', 'admin')
  );

alter table marginchat_users
  add column if not exists stripe_customer_id text;

alter table marginchat_users
  add column if not exists stripe_subscription_id text;

alter table marginchat_users
  add column if not exists billing_status text not null default 'inactive';

alter table marginchat_users
  add column if not exists billing_price_id text;

alter table marginchat_users
  add column if not exists billing_current_period_end timestamptz;

alter table marginchat_users
  add column if not exists billing_cancel_at_period_end boolean not null default false;

alter table marginchat_users
  add column if not exists trial_api_calls_used integer not null default 0;

alter table marginchat_users
  add column if not exists trial_api_calls_limit integer not null default 100;

alter table marginchat_users
  add column if not exists hosted_credit_balance_micros bigint not null default 0;

alter table marginchat_users
  drop constraint if exists marginchat_users_hosted_credit_balance_check;

alter table marginchat_users
  add constraint marginchat_users_hosted_credit_balance_check check (
    hosted_credit_balance_micros >= 0
  );

update marginchat_users
set trial_api_calls_used = greatest(coalesce(trial_api_calls_used, 0), 0);

update marginchat_users
set trial_api_calls_limit = greatest(coalesce(trial_api_calls_limit, 100), 1);

update marginchat_users
set billing_status = 'inactive'
where billing_status not in (
  'active',
  'canceled',
  'inactive',
  'incomplete',
  'incomplete_expired',
  'past_due',
  'paused',
  'trialing',
  'unpaid'
);

alter table marginchat_users
  drop constraint if exists marginchat_user_accounts_billing_status_check;

alter table marginchat_users
  add constraint marginchat_user_accounts_billing_status_check check (
    billing_status in (
      'active',
      'canceled',
      'inactive',
      'incomplete',
      'incomplete_expired',
      'past_due',
      'paused',
      'trialing',
      'unpaid'
    )
  );

alter table marginchat_users
  drop constraint if exists marginchat_user_accounts_trial_api_calls_used_check;

alter table marginchat_users
  add constraint marginchat_user_accounts_trial_api_calls_used_check check (
    trial_api_calls_used >= 0
  );

alter table marginchat_users
  drop constraint if exists marginchat_user_accounts_trial_api_calls_limit_check;

alter table marginchat_users
  add constraint marginchat_user_accounts_trial_api_calls_limit_check check (
    trial_api_calls_limit > 0
  );

update marginchat_users
set role = 'admin'
where lower(email) = 'sundinjon@gmail.com';

create unique index if not exists marginchat_user_accounts_stripe_customer_id_idx
  on marginchat_users (stripe_customer_id)
  where stripe_customer_id is not null;

create unique index if not exists marginchat_user_accounts_stripe_subscription_id_idx
  on marginchat_users (stripe_subscription_id)
  where stripe_subscription_id is not null;

create table if not exists marginchat_user_api_keys (
  user_id text not null references marginchat_users(id) on delete cascade,
  provider text not null,
  encrypted_api_key text not null,
  key_hint text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, provider),
  constraint marginchat_user_api_keys_provider_check check (
    provider in ('openai', 'gemini', 'huggingface', 'xai')
  )
);

create table if not exists marginchat_billing_ledger (
  id text primary key,
  user_id text not null references marginchat_users(id) on delete cascade,
  amount_micros bigint not null,
  entry_type text not null,
  stripe_checkout_session_id text,
  request_id text,
  created_at timestamptz not null default now(),
  constraint marginchat_billing_ledger_entry_type_check check (
    entry_type in ('stripe_credit_purchase', 'hosted_request', 'hosted_request_refund')
  )
);

create unique index if not exists marginchat_billing_ledger_stripe_session_idx
  on marginchat_billing_ledger (stripe_checkout_session_id)
  where stripe_checkout_session_id is not null;

create unique index if not exists marginchat_billing_ledger_request_charge_idx
  on marginchat_billing_ledger (request_id)
  where request_id is not null and entry_type = 'hosted_request';

create unique index if not exists marginchat_billing_ledger_request_refund_idx
  on marginchat_billing_ledger (request_id)
  where request_id is not null and entry_type = 'hosted_request_refund';

create table if not exists marginchat_user_sessions (
  id text primary key,
  user_id text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table if not exists marginchat_password_reset_tokens (
  token_hash text primary key,
  user_id text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists marginchat_password_reset_tokens_user_id_idx
  on marginchat_password_reset_tokens (user_id);

create index if not exists marginchat_password_reset_tokens_expires_at_idx
  on marginchat_password_reset_tokens (expires_at);

alter table marginchat_user_sessions
  drop constraint if exists auth_sessions_user_id_fkey;

alter table marginchat_user_sessions
  drop constraint if exists marginchat_user_sessions_user_id_fkey;

alter table marginchat_user_sessions
  alter column user_id type text using user_id::text;

create index if not exists marginchat_user_sessions_user_id_idx
  on marginchat_user_sessions (user_id);

create index if not exists marginchat_user_sessions_expires_at_idx
  on marginchat_user_sessions (expires_at);

create table if not exists marginchat_app_sessions (
  id text primary key,
  user_id text,
  root_conversation_id text,
  active_conversation_id text,
  rail_open boolean not null default true,
  pinned_thread_ids text[] not null default '{}'::text[],
  graph_layouts jsonb not null default '{}'::jsonb,
  conversation_groups jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table marginchat_app_sessions
  add column if not exists pinned_thread_ids text[] not null default '{}'::text[];

alter table marginchat_app_sessions
  add column if not exists user_id text;

alter table marginchat_app_sessions
  drop constraint if exists app_sessions_user_id_fkey;

alter table marginchat_app_sessions
  drop constraint if exists marginchat_app_sessions_user_id_fkey;

alter table marginchat_app_sessions
  alter column user_id type text using user_id::text;

alter table marginchat_app_sessions
  add column if not exists graph_layouts jsonb not null default '{}'::jsonb;

alter table marginchat_app_sessions
  add column if not exists conversation_groups jsonb not null default '{}'::jsonb;

alter table marginchat_app_sessions
  add column if not exists revision bigint not null default 0;

alter table marginchat_app_sessions
  drop constraint if exists marginchat_app_sessions_revision_check;

alter table marginchat_app_sessions
  add constraint marginchat_app_sessions_revision_check check (revision >= 0);

alter table marginchat_app_sessions
  add column if not exists default_service_id text;

alter table marginchat_app_sessions
  add column if not exists default_model_id text;

-- Remove paired service/model constraints before normalizing either column.
-- Existing constraints can otherwise reject the migration's intermediate rows.
alter table marginchat_app_sessions
  drop constraint if exists app_sessions_default_service_id_check;

alter table marginchat_app_sessions
  drop constraint if exists app_sessions_default_model_id_check;

update marginchat_app_sessions
set default_service_id = null
where
  default_service_id is not null
  and (
    btrim(default_service_id) = ''
    or default_service_id not in (
      'backend-services',
      'openai-api',
      'openai-agent',
      'gemini-api',
      'huggingface-api',
      'xai-api'
    )
  );

update marginchat_app_sessions
set default_model_id = null
where default_service_id is null and default_model_id is not null;

update marginchat_app_sessions
set default_model_id = case default_service_id
  when 'backend-services' then 'smart-routing'
  when 'openai-api' then 'gpt-5.6'
  when 'openai-agent' then 'gpt-5.6'
  when 'gemini-api' then 'gemini-3.1-pro-preview'
  when 'huggingface-api' then 'openai/gpt-oss-120b'
  when 'xai-api' then 'grok-4.5'
  else null
end
where
  default_service_id is not null
  and (
    default_model_id is null
    or btrim(default_model_id) = ''
    or (default_service_id = 'backend-services' and default_model_id not in ('smart-routing'))
    or (
      default_service_id = 'openai-api'
      and default_model_id not in (
        'gpt-5.6',
        'gpt-5.6-terra',
        'gpt-5.6-luna'
      )
    )
    or (
      default_service_id = 'openai-agent'
      and default_model_id not in (
        'gpt-5.6',
        'gpt-5.6-terra',
        'gpt-5.6-luna'
      )
    )
    or (
      default_service_id = 'gemini-api'
      and default_model_id not in (
        'gemini-3.1-pro-preview',
        'gemini-3.5-flash',
        'gemini-3.1-flash-lite'
      )
    )
    or (
      default_service_id = 'huggingface-api'
      and default_model_id not in (
        'moonshotai/Kimi-K3',
        'openai/gpt-oss-120b',
        'deepseek-ai/DeepSeek-R1',
        'Qwen/Qwen3-Coder-480B-A35B-Instruct'
      )
    )
    or (
      default_service_id = 'xai-api'
      and default_model_id not in (
        'grok-4.5',
        'grok-4.3'
      )
    )
  );

alter table marginchat_app_sessions
  alter column default_service_id set default 'backend-services';

alter table marginchat_app_sessions
  alter column default_model_id set default 'smart-routing';

alter table marginchat_app_sessions
  add constraint app_sessions_default_service_id_check check (
    default_service_id is null
    or default_service_id in (
      'backend-services',
      'openai-api',
      'openai-agent',
      'gemini-api',
      'huggingface-api',
      'xai-api'
    )
  );

alter table marginchat_app_sessions
  drop constraint if exists app_sessions_default_model_id_check;

alter table marginchat_app_sessions
  add constraint app_sessions_default_model_id_check check (
    (default_service_id is null and default_model_id is null)
    or (default_service_id = 'backend-services' and default_model_id in ('smart-routing'))
    or (
      default_service_id = 'openai-api'
      and default_model_id in (
        'gpt-5.6',
        'gpt-5.6-terra',
        'gpt-5.6-luna'
      )
    )
    or (
      default_service_id = 'openai-agent'
      and default_model_id in (
        'gpt-5.6',
        'gpt-5.6-terra',
        'gpt-5.6-luna'
      )
    )
    or (
      default_service_id = 'gemini-api'
      and default_model_id in (
        'gemini-3.1-pro-preview',
        'gemini-3.5-flash',
        'gemini-3.1-flash-lite'
      )
    )
    or (
      default_service_id = 'huggingface-api'
      and default_model_id in (
        'moonshotai/Kimi-K3',
        'openai/gpt-oss-120b',
        'deepseek-ai/DeepSeek-R1',
        'Qwen/Qwen3-Coder-480B-A35B-Instruct'
      )
    )
    or (
      default_service_id = 'xai-api'
      and default_model_id in (
        'grok-4.5',
        'grok-4.3'
      )
    )
  );

create unique index if not exists app_sessions_user_id_idx
  on marginchat_app_sessions (user_id)
  where user_id is not null;

create table if not exists marginchat_conversations (
  id text primary key,
  session_id text not null references marginchat_app_sessions(id) on delete cascade,
  title text not null,
  conversation_kind text not null default 'chat',
  parent_id text references marginchat_conversations(id) on delete cascade,
  service_id text not null,
  model_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

alter table marginchat_conversations
  add column if not exists conversation_kind text not null default 'chat';

alter table marginchat_conversations
  add column if not exists ai_settings jsonb;

alter table marginchat_conversations
  drop constraint if exists marginchat_conversations_kind_check;

alter table marginchat_conversations
  add constraint marginchat_conversations_kind_check check (
    conversation_kind in ('chat', 'note')
  );

alter table marginchat_conversations
  add column if not exists model_id text;

alter table marginchat_conversations
  drop constraint if exists conversations_service_id_check;

alter table marginchat_conversations
  add constraint conversations_service_id_check check (
    service_id in (
      'backend-services',
      'openai-api',
      'openai-agent',
      'gemini-api',
      'huggingface-api',
      'xai-api'
    )
  );

alter table marginchat_conversations
  drop constraint if exists conversations_model_id_check;

update marginchat_conversations
set model_id = case
  when service_id = 'gemini-api' and model_id = 'gemini-3.1-pro-preview-03-25'
    then 'gemini-3.1-pro-preview'
  when service_id = 'gemini-api' and model_id = 'gemini-3-flash-preview-06-17'
    then 'gemini-3.5-flash'
  when service_id = 'gemini-api' and model_id = 'gemini-3.1-flash-lite-preview-06-17'
    then 'gemini-3.1-flash-lite'
  when service_id = 'openai-api' and model_id = 'gpt-5.2'
    then 'gpt-5.6'
  when service_id = 'openai-api' and model_id = 'gpt-5.2-pro'
    then 'gpt-5.6-terra'
  when service_id = 'openai-api' and model_id = 'gpt-5-mini'
    then 'gpt-5.6-luna'
  when service_id in ('openai-api', 'openai-agent') and model_id = 'gpt-5.4'
    then 'gpt-5.6'
  when service_id in ('openai-api', 'openai-agent') and model_id in ('gpt-5.4-pro', 'gpt-5-chat-latest')
    then 'gpt-5.6-terra'
  when service_id in ('openai-api', 'openai-agent') and model_id in ('gpt-5.4-mini', 'gpt-5.4-nano')
    then 'gpt-5.6-luna'
  when service_id = 'gemini-api' and model_id = 'gemini-3-flash-preview'
    then 'gemini-3.5-flash'
  when service_id = 'gemini-api' and model_id = 'gemini-3.1-flash-lite-preview'
    then 'gemini-3.1-flash-lite'
  when service_id = 'xai-api' and model_id = 'grok-4.20-beta-latest-non-reasoning'
    then 'grok-4.5'
  when service_id = 'xai-api' and model_id in (
    'grok-4',
    'grok-4-fast',
    'grok-4-fast-non-reasoning',
    'grok-4-1-fast-reasoning',
    'grok-4-1-fast-non-reasoning'
  )
    then 'grok-4.3'
  when service_id = 'backend-services' and model_id = 'smart-routing'
    then 'smart-routing'
  when service_id = 'openai-api' and model_id in ('gpt-5.6', 'gpt-5.6-terra', 'gpt-5.6-luna')
    then model_id
  when service_id = 'openai-agent' and model_id in ('gpt-5.6', 'gpt-5.6-terra', 'gpt-5.6-luna')
    then model_id
  when service_id = 'gemini-api' and model_id in ('gemini-3.1-pro-preview', 'gemini-3.5-flash', 'gemini-3.1-flash-lite')
    then model_id
  when service_id = 'huggingface-api' and model_id in ('moonshotai/Kimi-K3', 'openai/gpt-oss-120b', 'deepseek-ai/DeepSeek-R1', 'Qwen/Qwen3-Coder-480B-A35B-Instruct')
    then model_id
  when service_id = 'xai-api' and model_id in (
    'grok-4.5',
    'grok-4.3'
  )
    then model_id
  else case service_id
  when 'backend-services' then 'smart-routing'
  when 'openai-api' then 'gpt-5.6'
  when 'openai-agent' then 'gpt-5.6'
  when 'gemini-api' then 'gemini-3.1-pro-preview'
  when 'huggingface-api' then 'openai/gpt-oss-120b'
  when 'xai-api' then 'grok-4.5'
  else 'smart-routing'
end
end
where
  model_id is null
  or btrim(model_id) = ''
  or (service_id = 'backend-services' and model_id not in ('smart-routing'))
  or (
    service_id = 'openai-api'
    and model_id not in (
      'gpt-5.6',
      'gpt-5.6-terra',
      'gpt-5.6-luna'
    )
  )
  or (
    service_id = 'openai-agent'
    and model_id not in (
      'gpt-5.6',
      'gpt-5.6-terra',
      'gpt-5.6-luna'
    )
  )
  or (
    service_id = 'gemini-api'
    and model_id not in (
      'gemini-3.1-pro-preview',
      'gemini-3.5-flash',
      'gemini-3.1-flash-lite'
    )
  )
  or (
    service_id = 'huggingface-api'
    and model_id not in (
      'moonshotai/Kimi-K3',
      'openai/gpt-oss-120b',
      'deepseek-ai/DeepSeek-R1',
      'Qwen/Qwen3-Coder-480B-A35B-Instruct'
    )
  )
  or (
    service_id = 'xai-api'
    and model_id not in (
      'grok-4.5',
      'grok-4.3'
    )
  );

alter table marginchat_conversations
  alter column model_id set default 'smart-routing';

alter table marginchat_conversations
  alter column model_id set not null;

alter table marginchat_conversations
  add constraint conversations_model_id_check check (
    (service_id = 'backend-services' and model_id in ('smart-routing'))
    or (
      service_id = 'openai-api'
      and model_id in (
        'gpt-5.6',
        'gpt-5.6-terra',
        'gpt-5.6-luna'
      )
    )
    or (
      service_id = 'openai-agent'
      and model_id in (
        'gpt-5.6',
        'gpt-5.6-terra',
        'gpt-5.6-luna'
      )
    )
    or (
      service_id = 'gemini-api'
      and model_id in (
        'gemini-3.1-pro-preview',
        'gemini-3.5-flash',
        'gemini-3.1-flash-lite'
      )
    )
    or (
      service_id = 'huggingface-api'
      and model_id in (
        'moonshotai/Kimi-K3',
        'openai/gpt-oss-120b',
        'deepseek-ai/DeepSeek-R1',
        'Qwen/Qwen3-Coder-480B-A35B-Instruct'
      )
    )
    or (
      service_id = 'xai-api'
      and model_id in (
        'grok-4.5',
        'grok-4.3'
      )
    )
  );

create table if not exists marginchat_messages (
  id text primary key,
  conversation_id text not null references marginchat_conversations(id) on delete cascade,
  role text not null check (role in ('system', 'user', 'assistant')),
  content text not null,
  created_at timestamptz not null
);

alter table marginchat_messages
  add column if not exists execution_metadata jsonb;

create table if not exists marginchat_documents (
  id text primary key,
  user_id text not null references marginchat_users(id) on delete cascade,
  filename text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  original_bytes bytea not null,
  status text not null default 'processing',
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint marginchat_documents_status_check check (
    status in ('processing', 'ready', 'failed')
  )
);

create table if not exists marginchat_document_chunks (
  id text primary key,
  document_id text not null references marginchat_documents(id) on delete cascade,
  chunk_index integer not null check (chunk_index >= 0),
  page_number integer check (page_number is null or page_number > 0),
  content text not null,
  token_count integer not null check (token_count > 0),
  embedding_model text not null,
  embedding vector(1536) not null,
  unique (document_id, chunk_index)
);

create table if not exists marginchat_conversation_documents (
  conversation_id text not null references marginchat_conversations(id) on delete cascade,
  document_id text not null references marginchat_documents(id) on delete cascade,
  attached_at timestamptz not null default now(),
  primary key (conversation_id, document_id)
);

create table if not exists marginchat_branch_anchors (
  id text primary key,
  conversation_id text not null unique references marginchat_conversations(id) on delete cascade,
  source_conversation_id text not null references marginchat_conversations(id) on delete cascade,
  source_message_id text not null references marginchat_messages(id) on delete cascade,
  start_offset integer not null check (start_offset >= 0),
  end_offset integer not null check (end_offset > start_offset),
  quote text not null,
  prompt text not null,
  created_at timestamptz not null
);

create table if not exists marginchat_conversation_notes (
  id text primary key,
  conversation_id text not null references marginchat_conversations(id) on delete cascade,
  source_message_id text references marginchat_messages(id) on delete cascade,
  content text not null,
  note_kind text not null default 'comment',
  start_offset integer,
  end_offset integer,
  quote text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  constraint marginchat_conversation_notes_anchor_check check (
    (source_message_id is null and start_offset is null and end_offset is null and quote is null)
    or
    (source_message_id is not null and start_offset is null and end_offset is null and quote is null)
    or
    (source_message_id is not null and start_offset is not null and end_offset is not null and quote is not null and end_offset > start_offset)
  )
);

alter table marginchat_conversation_notes
  add column if not exists note_kind text not null default 'comment';

alter table marginchat_conversation_notes
  drop constraint if exists marginchat_conversation_notes_kind_check;

alter table marginchat_conversation_notes
  add constraint marginchat_conversation_notes_kind_check check (
    note_kind in ('comment', 'side-chat', 'standalone')
  );

create index if not exists conversations_session_parent_created_idx
  on marginchat_conversations (session_id, parent_id, created_at);

create index if not exists messages_conversation_created_idx
  on marginchat_messages (conversation_id, created_at);

create index if not exists documents_user_created_idx
  on marginchat_documents (user_id, created_at desc);

create index if not exists conversation_documents_document_idx
  on marginchat_conversation_documents (document_id);

create index if not exists document_chunks_document_idx
  on marginchat_document_chunks (document_id, chunk_index);

create index if not exists document_chunks_embedding_hnsw_idx
  on marginchat_document_chunks using hnsw (embedding vector_cosine_ops);

create index if not exists branch_anchors_source_message_idx
  on marginchat_branch_anchors (source_conversation_id, source_message_id);

create index if not exists conversation_notes_conversation_created_idx
  on marginchat_conversation_notes (conversation_id, created_at);

create index if not exists conversation_notes_source_message_idx
  on marginchat_conversation_notes (source_message_id)
  where source_message_id is not null;

-- Preserve existing credits and charges while adding monthly funding and usage holds.
alter table marginchat_users add column if not exists billing_revision bigint not null default 0;
alter table marginchat_billing_ledger
  add column if not exists stripe_invoice_id text,
  add column if not exists description text,
  add column if not exists receipt_url text,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

alter table marginchat_billing_ledger
  drop constraint if exists marginchat_billing_ledger_entry_type_check;
alter table marginchat_billing_ledger
  add constraint marginchat_billing_ledger_entry_type_check check (
    entry_type in ('stripe_credit_purchase', 'stripe_subscription_credit', 'hosted_request', 'hosted_request_refund')
  );

create unique index if not exists marginchat_billing_ledger_stripe_invoice_idx
  on marginchat_billing_ledger (stripe_invoice_id) where stripe_invoice_id is not null;
create index if not exists marginchat_billing_ledger_user_history_idx
  on marginchat_billing_ledger (user_id, created_at desc, id desc);

-- Available credit is reduced when a hold is created. Only settled usage enters
-- the ledger; unused reserved funds return to available credit atomically.
create table if not exists marginchat_usage_reservations (
  request_id text primary key,
  user_id text not null references marginchat_users(id) on delete cascade,
  reserved_micros bigint not null check (reserved_micros > 0),
  charged_micros bigint,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  constraint marginchat_usage_reservation_settlement_check check (
    (charged_micros is null and settled_at is null)
    or (charged_micros is not null and charged_micros >= 0 and charged_micros <= reserved_micros and settled_at is not null)
  )
);
create index if not exists marginchat_usage_reservations_pending_idx
  on marginchat_usage_reservations (user_id) where settled_at is null;

-- Expand selectable models without rewriting saved choices or execution receipts.
-- Retain the earlier catalog IDs so existing chats and older clients remain valid.
alter table marginchat_app_sessions
  drop constraint if exists app_sessions_default_model_id_check;
alter table marginchat_app_sessions
  add constraint app_sessions_default_model_id_check check (
    (default_service_id is null and default_model_id is null)
    or (default_service_id = 'backend-services' and default_model_id = 'smart-routing')
    or (
      default_service_id in ('openai-api', 'openai-agent')
      and default_model_id in (
        'gpt-6-astra', 'gpt-5.6', 'gpt-5.6-terra', 'gpt-5.6-luna'
      )
    )
    or (
      default_service_id = 'gemini-api'
      and default_model_id in (
        'gemini-3.8-flash', 'gemini-3.5-flash-lite',
        'gemini-3.1-pro-preview', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'
      )
    )
    or (
      default_service_id = 'huggingface-api'
      and default_model_id in (
        'deepseek-ai/DeepSeek-V4.1-Flash',
        'deepseek-ai/DeepSeek-V4-Pro-0813',
        'Qwen/Qwen3.8-27B',
        'zai-org/GLM-5.3',
        'moonshotai/Kimi-K3',
        'Qwen/Qwen3.8-2.4T-A95B',
        'MiniMaxAI/MiniMax-M3',
        'openai/gpt-oss-120b',
        'deepseek-ai/DeepSeek-R1',
        'Qwen/Qwen3-Coder-480B-A35B-Instruct'
      )
    )
    or (
      default_service_id = 'xai-api'
      and default_model_id in ('grok-4.6', 'grok-4.5', 'grok-4.3')
    )
  );

alter table marginchat_conversations
  drop constraint if exists conversations_model_id_check;
alter table marginchat_conversations
  add constraint conversations_model_id_check check (
    (service_id = 'backend-services' and model_id = 'smart-routing')
    or (
      service_id in ('openai-api', 'openai-agent')
      and model_id in (
        'gpt-6-astra', 'gpt-5.6', 'gpt-5.6-terra', 'gpt-5.6-luna'
      )
    )
    or (
      service_id = 'gemini-api'
      and model_id in (
        'gemini-3.8-flash', 'gemini-3.5-flash-lite',
        'gemini-3.1-pro-preview', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'
      )
    )
    or (
      service_id = 'huggingface-api'
      and model_id in (
        'deepseek-ai/DeepSeek-V4.1-Flash',
        'deepseek-ai/DeepSeek-V4-Pro-0813',
        'Qwen/Qwen3.8-27B',
        'zai-org/GLM-5.3',
        'moonshotai/Kimi-K3',
        'Qwen/Qwen3.8-2.4T-A95B',
        'MiniMaxAI/MiniMax-M3',
        'openai/gpt-oss-120b',
        'deepseek-ai/DeepSeek-R1',
        'Qwen/Qwen3-Coder-480B-A35B-Instruct'
      )
    )
    or (
      service_id = 'xai-api'
      and model_id in ('grok-4.6', 'grok-4.5', 'grok-4.3')
    )
  );

-- The database defaults to Automatic. Per-provider defaults belong to the
-- application catalog; a single column default cannot depend on service_id.
alter table marginchat_app_sessions
  alter column default_service_id set default 'backend-services',
  alter column default_model_id set default 'smart-routing';
alter table marginchat_conversations
  alter column model_id set default 'smart-routing';

-- Preserve manual grouping, including an explicit choice to stay ungrouped.
alter table marginchat_conversations
  add column if not exists grouping_mode text
  check (grouping_mode in ('manual', 'automatic'));

-- Preserve legacy internal identities and foreign keys while allowing the same
-- portable attachment identity to belong to more than one account. The nullable
-- column and coalesced index also accept writes from the serving older release.
alter table marginchat_documents add column public_id text;
update marginchat_documents set public_id = id;
create unique index marginchat_documents_owner_public_id_idx
  on marginchat_documents (user_id, (coalesce(public_id, id)));

-- Committed with the content projection so incremental rebuilds can trust which
-- metadata and body revisions have already reached the feature database.
alter table marginchat_vault_projections
  add column attachment_revisions jsonb not null default '{}'::jsonb;

-- An older serving application can advance the projection revision without
-- refreshing its attachment map. Bind new maps to the revision they describe;
-- existing maps remain untrusted until the next successful projection.
alter table marginchat_vault_projections
  add column if not exists attachment_checkpoint_revision bigint;

-- Editable content is independent of immutable AI message history. Anchors can
-- address a document block even when it was authored without an AI message.
alter table marginchat_conversations add column if not exists editable_document jsonb;
alter table marginchat_branch_anchors add column if not exists source_block_id text;
alter table marginchat_conversation_notes add column if not exists source_block_id text;

do $$
declare reference record;
begin
  for reference in
    select conrelid::regclass as table_name, conname from pg_constraint
    where contype = 'f' and confrelid = 'marginchat_messages'::regclass
      and conrelid in ('marginchat_branch_anchors'::regclass, 'marginchat_conversation_notes'::regclass)
  loop
    execute format('alter table %s drop constraint %I', reference.table_name, reference.conname);
  end loop;
end $$;

-- Document panes can move or minimize without changing their original ancestry.
alter table marginchat_conversations add column if not exists document_layout jsonb;

-- Pinned document panes persist independently of the active document family.
alter table marginchat_app_sessions add column if not exists document_dock jsonb;

-- Expand selectable models without rewriting saved choices or execution receipts.
-- Retain the earlier catalog IDs so existing chats and older clients remain valid.
alter table marginchat_app_sessions
  drop constraint if exists app_sessions_default_model_id_check;
alter table marginchat_app_sessions
  add constraint app_sessions_default_model_id_check check (
    (default_service_id is null and default_model_id is null)
    or (default_service_id = 'backend-services' and default_model_id = 'smart-routing')
    or (
      default_service_id in ('openai-api', 'openai-agent')
      and default_model_id in (
        'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6', 'gpt-5.6-terra', 'gpt-5.6-luna'
      )
    )
    or (
      default_service_id = 'gemini-api'
      and default_model_id in (
        'gemini-3.8-flash', 'gemini-3.5-flash-lite',
        'gemini-3.1-pro-preview', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'
      )
    )
    or (
      default_service_id = 'huggingface-api'
      and default_model_id in (
        'deepseek-ai/DeepSeek-V4.1-Flash',
        'deepseek-ai/DeepSeek-V4-Pro-0813',
        'Qwen/Qwen3.8-27B',
        'zai-org/GLM-5.3',
        'moonshotai/Kimi-K3',
        'Qwen/Qwen3.8-2.4T-A95B',
        'MiniMaxAI/MiniMax-M3',
        'openai/gpt-oss-120b',
        'deepseek-ai/DeepSeek-R1',
        'Qwen/Qwen3-Coder-480B-A35B-Instruct'
      )
    )
    or (
      default_service_id = 'xai-api'
      and default_model_id in ('grok-4.7', 'grok-4.6', 'grok-4.5', 'grok-4.3')
    )
  );

alter table marginchat_conversations
  drop constraint if exists conversations_model_id_check;
alter table marginchat_conversations
  add constraint conversations_model_id_check check (
    (service_id = 'backend-services' and model_id = 'smart-routing')
    or (
      service_id in ('openai-api', 'openai-agent')
      and model_id in (
        'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6', 'gpt-5.6-terra', 'gpt-5.6-luna'
      )
    )
    or (
      service_id = 'gemini-api'
      and model_id in (
        'gemini-3.8-flash', 'gemini-3.5-flash-lite',
        'gemini-3.1-pro-preview', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'
      )
    )
    or (
      service_id = 'huggingface-api'
      and model_id in (
        'deepseek-ai/DeepSeek-V4.1-Flash',
        'deepseek-ai/DeepSeek-V4-Pro-0813',
        'Qwen/Qwen3.8-27B',
        'zai-org/GLM-5.3',
        'moonshotai/Kimi-K3',
        'Qwen/Qwen3.8-2.4T-A95B',
        'MiniMaxAI/MiniMax-M3',
        'openai/gpt-oss-120b',
        'deepseek-ai/DeepSeek-R1',
        'Qwen/Qwen3-Coder-480B-A35B-Instruct'
      )
    )
    or (
      service_id = 'xai-api'
      and model_id in ('grok-4.7', 'grok-4.6', 'grok-4.5', 'grok-4.3')
    )
  );

-- The database defaults to Automatic. Per-provider defaults belong to the
-- application catalog; a single column default cannot depend on service_id.
alter table marginchat_app_sessions
  alter column default_service_id set default 'backend-services',
  alter column default_model_id set default 'smart-routing';
alter table marginchat_conversations
  alter column model_id set default 'smart-routing';

-- The public map: each member's saved exploration, plus AI answers which every
-- member can read. Topics are Wikidata item IDs; answers keep their own copy of
-- the related topics so readers never depend on the asker's map.
create table if not exists marginchat_public_map_states (
  user_id text primary key references marginchat_users(id) on delete cascade,
  state jsonb not null,
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);

create table if not exists marginchat_public_answers (
  id uuid primary key,
  topic_id text not null check (topic_id ~ '^Q[1-9][0-9]*$'),
  topic_label text not null check (char_length(topic_label) between 1 and 200),
  question text not null check (char_length(question) between 3 and 500),
  answer text not null check (char_length(answer) between 1 and 3000),
  related jsonb not null default '[]'::jsonb check (jsonb_typeof(related) = 'array'),
  author_id text references marginchat_users(id) on delete set null,
  author_name text not null default '' check (char_length(author_name) <= 80),
  created_at timestamptz not null default now()
);

create index if not exists marginchat_public_answers_topic_idx
  on marginchat_public_answers (topic_id, created_at desc);
create index if not exists marginchat_public_answers_recent_idx
  on marginchat_public_answers (created_at desc);

-- Add Anthropic Claude as a provider and refresh the model catalog. Earlier IDs
-- stay valid so saved chats, preferences, and execution receipts are untouched.
alter table marginchat_user_api_keys
  drop constraint if exists marginchat_user_api_keys_provider_check;
alter table marginchat_user_api_keys
  add constraint marginchat_user_api_keys_provider_check check (
    provider in ('openai', 'anthropic', 'gemini', 'huggingface', 'xai')
  );

alter table marginchat_app_sessions
  drop constraint if exists app_sessions_default_service_id_check;
alter table marginchat_app_sessions
  add constraint app_sessions_default_service_id_check check (
    default_service_id is null
    or default_service_id in (
      'backend-services',
      'openai-api',
      'openai-agent',
      'anthropic-api',
      'gemini-api',
      'huggingface-api',
      'xai-api'
    )
  );

alter table marginchat_conversations
  drop constraint if exists conversations_service_id_check;
alter table marginchat_conversations
  add constraint conversations_service_id_check check (
    service_id in (
      'backend-services',
      'openai-api',
      'openai-agent',
      'anthropic-api',
      'gemini-api',
      'huggingface-api',
      'xai-api'
    )
  );

alter table marginchat_app_sessions
  drop constraint if exists app_sessions_default_model_id_check;
alter table marginchat_app_sessions
  add constraint app_sessions_default_model_id_check check (
    (default_service_id is null and default_model_id is null)
    or (default_service_id = 'backend-services' and default_model_id = 'smart-routing')
    or (
      default_service_id in ('openai-api', 'openai-agent')
      and default_model_id in (
        'gpt-6-astra', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6', 'gpt-5.6-terra', 'gpt-5.6-luna'
      )
    )
    or (
      default_service_id = 'anthropic-api'
      and default_model_id in ('claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-1')
    )
    or (
      default_service_id = 'gemini-api'
      and default_model_id in (
        'gemini-3.8-flash', 'gemini-3.5-flash-lite',
        'gemini-3.1-pro-preview', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'
      )
    )
    or (
      default_service_id = 'huggingface-api'
      and default_model_id in (
        'deepseek-ai/DeepSeek-V4.1-Flash',
        'deepseek-ai/DeepSeek-V4-Pro-0813',
        'Qwen/Qwen3.8-27B',
        'zai-org/GLM-5.3',
        'zai-org/GLM-5.3-Flash',
        'moonshotai/Kimi-K3',
        'Qwen/Qwen3.8-2.4T-A95B',
        'MiniMaxAI/MiniMax-M3',
        'openai/gpt-oss-120b',
        'deepseek-ai/DeepSeek-R1',
        'Qwen/Qwen3-Coder-480B-A35B-Instruct'
      )
    )
    or (
      default_service_id = 'xai-api'
      and default_model_id in ('grok-4.7', 'grok-4.6', 'grok-4.5', 'grok-4.3')
    )
  );

alter table marginchat_conversations
  drop constraint if exists conversations_model_id_check;
alter table marginchat_conversations
  add constraint conversations_model_id_check check (
    (service_id = 'backend-services' and model_id = 'smart-routing')
    or (
      service_id in ('openai-api', 'openai-agent')
      and model_id in (
        'gpt-6-astra', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6', 'gpt-5.6-terra', 'gpt-5.6-luna'
      )
    )
    or (
      service_id = 'anthropic-api'
      and model_id in ('claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-1')
    )
    or (
      service_id = 'gemini-api'
      and model_id in (
        'gemini-3.8-flash', 'gemini-3.5-flash-lite',
        'gemini-3.1-pro-preview', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'
      )
    )
    or (
      service_id = 'huggingface-api'
      and model_id in (
        'deepseek-ai/DeepSeek-V4.1-Flash',
        'deepseek-ai/DeepSeek-V4-Pro-0813',
        'Qwen/Qwen3.8-27B',
        'zai-org/GLM-5.3',
        'zai-org/GLM-5.3-Flash',
        'moonshotai/Kimi-K3',
        'Qwen/Qwen3.8-2.4T-A95B',
        'MiniMaxAI/MiniMax-M3',
        'openai/gpt-oss-120b',
        'deepseek-ai/DeepSeek-R1',
        'Qwen/Qwen3-Coder-480B-A35B-Instruct'
      )
    )
    or (
      service_id = 'xai-api'
      and model_id in ('grok-4.7', 'grok-4.6', 'grok-4.5', 'grok-4.3')
    )
  );

-- One meaning fingerprint (embedding) per document, so the map can group
-- documents about the same subject. content_hash names the text it was made
-- from; a document whose title or text changed is embedded again. Vectors are
-- stored as signed bytes, one per dimension, scaled to the largest component.
create table if not exists marginchat_topic_embeddings (
  session_id text not null references marginchat_app_sessions(id) on delete cascade,
  conversation_id text not null,
  content_hash text not null check (content_hash ~ '^[a-f0-9]{32}$'),
  embedding_model text not null,
  embedding bytea not null check (octet_length(embedding) between 1 and 4096),
  updated_at timestamptz not null default now(),
  primary key (session_id, conversation_id)
);

create index if not exists marginchat_topic_embeddings_updated_idx
  on marginchat_topic_embeddings (session_id, updated_at);

-- Documents the user moved to another subject cluster on the map. Each sits
-- with the cluster of anchor_conversation_id instead of where its embedding
-- put it.
create table if not exists marginchat_topic_placements (
  session_id text not null references marginchat_app_sessions(id) on delete cascade,
  conversation_id text not null,
  anchor_conversation_id text not null,
  updated_at timestamptz not null default now(),
  primary key (session_id, conversation_id)
);

-- Search by keyword and by meaning over every saved document, note, chat and
-- uploaded file. Each source is split into passages; fingerprint records which
-- version of the source (its row version) the passages were made from.
create table if not exists marginchat_vault_passage_sources (
  session_id text not null references marginchat_app_sessions(id) on delete cascade,
  source_kind text not null check (source_kind in ('conversation', 'attachment')),
  source_id text not null,
  item_kind text not null check (item_kind in ('document', 'note', 'chat', 'file')),
  title text not null,
  fingerprint text not null,
  passage_count integer not null default 0 check (passage_count >= 0),
  error text,
  updated_at timestamptz,
  indexed_at timestamptz not null default now(),
  primary key (session_id, source_kind, source_id)
);

-- A passage is identified by the hash of the exact text that is embedded, so
-- an edit elsewhere in its document keeps its embedding. topic_hash is set on
-- a document's opening passage, whose text is the same as its topic embedding's
-- (marginchat_topic_embeddings), so the two share one embedding request.
create table if not exists marginchat_vault_passages (
  session_id text not null,
  source_kind text not null,
  source_id text not null,
  content_hash text not null check (content_hash ~ '^[a-f0-9]{32}$'),
  passage_index integer not null check (passage_index >= 0),
  title text not null,
  heading text,
  content text not null,
  block_id text,
  page_number integer check (page_number is null or page_number > 0),
  char_start integer not null default 0 check (char_start >= 0),
  topic_hash text check (topic_hash is null or topic_hash ~ '^[a-f0-9]{32}$'),
  embedding_model text,
  embedding halfvec(512),
  search tsvector generated always as (
    setweight(to_tsvector('english', title), 'A')
    || setweight(to_tsvector('english', coalesce(heading, '')), 'B')
    || to_tsvector('english', content)
  ) stored,
  primary key (session_id, source_kind, source_id, content_hash),
  foreign key (session_id, source_kind, source_id)
    references marginchat_vault_passage_sources (session_id, source_kind, source_id) on delete cascade
);

create index if not exists marginchat_vault_passages_search_idx
  on marginchat_vault_passages using gin (search);

create index if not exists marginchat_vault_passages_embedding_idx
  on marginchat_vault_passages using hnsw (embedding halfvec_cosine_ops);

create index if not exists marginchat_vault_passages_unembedded_idx
  on marginchat_vault_passages (session_id, passage_index) where embedding is null;

-- Whether the user lets their vault text be sent for embeddings. No row means yes.
create table if not exists marginchat_vault_index_settings (
  user_id text primary key references marginchat_users(id) on delete cascade,
  cloud_embeddings boolean not null default true,
  updated_at timestamptz not null default now()
);

-- One row per desktop installer download from marginchat.com/download. The
-- location columns come from Vercel's edge headers and are approximate.
create table if not exists marginchat_desktop_downloads (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  target text not null,
  platform text not null,
  version text not null,
  asset_name text not null,
  user_id text references marginchat_users(id) on delete set null,
  ip_address text,
  user_agent text,
  os text,
  accept_language text,
  referer text,
  source text,
  country text,
  region text,
  city text,
  postal_code text,
  latitude double precision,
  longitude double precision,
  timezone text
);

create index if not exists marginchat_desktop_downloads_created_idx
  on marginchat_desktop_downloads (created_at desc);

-- PDFs in the cloud vault are indexed for search like uploaded files. Their
-- source_id is the ID of the file's document, so a match opens that document.
alter table marginchat_vault_passage_sources
  drop constraint if exists marginchat_vault_passage_sources_source_kind_check;
alter table marginchat_vault_passage_sources
  add constraint marginchat_vault_passage_sources_source_kind_check
  check (source_kind in ('conversation', 'attachment', 'vault-file'));

-- Personal tokens that let an outside AI agent (Claude Code, Cursor and other
-- MCP clients) reach a member's cloud vault through /api/mcp. Only the token's
-- hash is stored; the token itself is shown once, when it is made.
create table if not exists marginchat_mcp_tokens (
  id text primary key,
  user_id text not null references marginchat_users(id) on delete cascade,
  name text not null,
  token_hash text not null unique,
  scope text not null default 'read' check (scope in ('read', 'write')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_used_at timestamptz
);

create index if not exists marginchat_mcp_tokens_user_idx
  on marginchat_mcp_tokens(user_id);

-- OAuth for MCP connectors (ChatGPT, claude.ai): clients register themselves,
-- a member approves one on Margin Chat's consent page, and the client trades the
-- one-time code for an access token. The access token is a row in
-- marginchat_mcp_tokens, so it lists and revokes with the member's other agents.
create table if not exists marginchat_oauth_clients (
  client_id text primary key,
  client_name text not null,
  redirect_uris jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists marginchat_oauth_codes (
  code_hash text primary key,
  client_id text not null references marginchat_oauth_clients(client_id) on delete cascade,
  user_id text not null references marginchat_users(id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null,
  scope text not null check (scope in ('read', 'write')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- A connector's row: its access token expires within the hour and is renewed
-- with the refresh token, which lasts until expires_at and rotates on each use.
alter table marginchat_mcp_tokens
  add column if not exists client_id text references marginchat_oauth_clients(client_id) on delete cascade;
alter table marginchat_mcp_tokens
  add column if not exists refresh_token_hash text unique;
alter table marginchat_mcp_tokens
  add column if not exists access_expires_at timestamptz;

-- Add Meta's Model API as a provider with Muse Wonder, Agent mode's default model.
-- Earlier IDs stay valid so saved chats, preferences, and execution receipts are untouched.
alter table marginchat_user_api_keys
  drop constraint if exists marginchat_user_api_keys_provider_check;
alter table marginchat_user_api_keys
  add constraint marginchat_user_api_keys_provider_check check (
    provider in ('openai', 'anthropic', 'gemini', 'huggingface', 'xai', 'meta')
  );

alter table marginchat_app_sessions
  drop constraint if exists app_sessions_default_service_id_check;
alter table marginchat_app_sessions
  add constraint app_sessions_default_service_id_check check (
    default_service_id is null
    or default_service_id in (
      'backend-services',
      'openai-api',
      'openai-agent',
      'anthropic-api',
      'gemini-api',
      'huggingface-api',
      'xai-api',
      'meta-api'
    )
  );

alter table marginchat_conversations
  drop constraint if exists conversations_service_id_check;
alter table marginchat_conversations
  add constraint conversations_service_id_check check (
    service_id in (
      'backend-services',
      'openai-api',
      'openai-agent',
      'anthropic-api',
      'gemini-api',
      'huggingface-api',
      'xai-api',
      'meta-api'
    )
  );

alter table marginchat_app_sessions
  drop constraint if exists app_sessions_default_model_id_check;
alter table marginchat_app_sessions
  add constraint app_sessions_default_model_id_check check (
    (default_service_id is null and default_model_id is null)
    or (default_service_id = 'backend-services' and default_model_id = 'smart-routing')
    or (
      default_service_id in ('openai-api', 'openai-agent')
      and default_model_id in (
        'gpt-6-astra', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6', 'gpt-5.6-terra', 'gpt-5.6-luna'
      )
    )
    or (
      default_service_id = 'anthropic-api'
      and default_model_id in ('claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-1')
    )
    or (
      default_service_id = 'gemini-api'
      and default_model_id in (
        'gemini-3.8-flash', 'gemini-3.5-flash-lite',
        'gemini-3.1-pro-preview', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'
      )
    )
    or (
      default_service_id = 'huggingface-api'
      and default_model_id in (
        'deepseek-ai/DeepSeek-V4.1-Flash',
        'deepseek-ai/DeepSeek-V4-Pro-0813',
        'Qwen/Qwen3.8-27B',
        'zai-org/GLM-5.3',
        'zai-org/GLM-5.3-Flash',
        'moonshotai/Kimi-K3',
        'Qwen/Qwen3.8-2.4T-A95B',
        'MiniMaxAI/MiniMax-M3',
        'openai/gpt-oss-120b',
        'deepseek-ai/DeepSeek-R1',
        'Qwen/Qwen3-Coder-480B-A35B-Instruct'
      )
    )
    or (
      default_service_id = 'xai-api'
      and default_model_id in ('grok-4.7', 'grok-4.6', 'grok-4.5', 'grok-4.3')
    )
    or (
      default_service_id = 'meta-api'
      and default_model_id in ('muse-wonder-1.0')
    )
  );

alter table marginchat_conversations
  drop constraint if exists conversations_model_id_check;
alter table marginchat_conversations
  add constraint conversations_model_id_check check (
    (service_id = 'backend-services' and model_id = 'smart-routing')
    or (
      service_id in ('openai-api', 'openai-agent')
      and model_id in (
        'gpt-6-astra', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6', 'gpt-5.6-terra', 'gpt-5.6-luna'
      )
    )
    or (
      service_id = 'anthropic-api'
      and model_id in ('claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-1')
    )
    or (
      service_id = 'gemini-api'
      and model_id in (
        'gemini-3.8-flash', 'gemini-3.5-flash-lite',
        'gemini-3.1-pro-preview', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'
      )
    )
    or (
      service_id = 'huggingface-api'
      and model_id in (
        'deepseek-ai/DeepSeek-V4.1-Flash',
        'deepseek-ai/DeepSeek-V4-Pro-0813',
        'Qwen/Qwen3.8-27B',
        'zai-org/GLM-5.3',
        'zai-org/GLM-5.3-Flash',
        'moonshotai/Kimi-K3',
        'Qwen/Qwen3.8-2.4T-A95B',
        'MiniMaxAI/MiniMax-M3',
        'openai/gpt-oss-120b',
        'deepseek-ai/DeepSeek-R1',
        'Qwen/Qwen3-Coder-480B-A35B-Instruct'
      )
    )
    or (
      service_id = 'xai-api'
      and model_id in ('grok-4.7', 'grok-4.6', 'grok-4.5', 'grok-4.3')
    )
    or (
      service_id = 'meta-api'
      and model_id in ('muse-wonder-1.0')
    )
  );

-- A document the user hides from AI (frontmatter `hide-from-ai: true`) is left
-- out of Agent search and reads, search by meaning, topic embeddings and
-- connected apps. Every existing document stays visible.
alter table marginchat_conversations
  add column if not exists ai_hidden boolean not null default false;

-- An Ask AI or agent reply keeps running when the browser that asked for it
-- disconnects, which phones do when the user switches tabs or apps. The server
-- saves the reply here as it goes, so the browser can pick it up when it comes
-- back, and so Stop reaches whichever server instance is writing the reply.
create table if not exists marginchat_chat_runs (
  id text primary key,
  user_id text not null references marginchat_users(id) on delete cascade,
  status text not null default 'running' check (status in ('running', 'complete', 'failed', 'cancelled')),
  reply text not null default '',
  metadata jsonb,
  documents jsonb not null default '[]'::jsonb,
  error text,
  status_code integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists marginchat_chat_runs_user_idx
  on marginchat_chat_runs(user_id, updated_at);

-- Each document's topic embedding as a pgvector column, so the server finds
-- the documents nearest in meaning. Before, the map compared every pair in
-- the browser, which capped grouping by subject at 3,000 documents.
--
-- The stored bytes are signed int8 components scaled to the largest one;
-- cosine distance does not mind the scale, so no document is re-embedded.
create or replace function marginchat_int8_halfvec(bytes bytea) returns halfvec
language sql immutable strict as $$
  select (select array_agg((case when b > 127 then b - 256 else b end)::real order by i)
          from generate_series(0, octet_length(bytes) - 1) as i
          cross join lateral (select get_byte(bytes, i) as b) as byte)::halfvec
$$;

alter table marginchat_topic_embeddings
  add column if not exists vector halfvec(512);

update marginchat_topic_embeddings
  set vector = marginchat_int8_halfvec(embedding)
  where vector is null and octet_length(embedding) = 512;

create index if not exists marginchat_topic_embeddings_vector_idx
  on marginchat_topic_embeddings using hnsw (vector halfvec_cosine_ops);

-- The 12 documents nearest in meaning to each document, kept up to date as
-- documents are embedded. The map groups by these instead of every pair.
create table if not exists marginchat_topic_neighbours (
  session_id text not null references marginchat_app_sessions(id) on delete cascade,
  conversation_id text not null,
  neighbour_id text not null,
  similarity real not null,
  updated_at timestamptz not null default now(),
  primary key (session_id, conversation_id, neighbour_id)
);

create index if not exists marginchat_topic_neighbours_updated_idx
  on marginchat_topic_neighbours (session_id, updated_at);

-- The landscape: one position per document on a plane where documents close
-- in meaning sit close together, laid out on the server from each document's
-- nearest neighbours (marginchat_topic_neighbours). Region numbers group the
-- positions into named areas, largest first; -1 is none.
create table if not exists marginchat_landscape_positions (
  session_id text not null references marginchat_app_sessions(id) on delete cascade,
  conversation_id text not null,
  x real not null,
  y real not null,
  region integer not null default -1,
  primary key (session_id, conversation_id)
);

create table if not exists marginchat_landscapes (
  session_id text primary key references marginchat_app_sessions(id) on delete cascade,
  computed_at timestamptz not null default now(),
  documents integer not null,
  regions integer not null
);

-- The literature library: papers from PubMed kept beside the vault, never in
-- it. A paper is public and stored once however many readers import it; a
-- field (a search the reader imported) and its layout belong to the reader.
create table if not exists marginchat_library_works (
  id text primary key check (id ~ '^pubmed:[0-9]{1,12}$'),
  title text not null,
  abstract text not null default '',
  year integer,
  journal text,
  doi text,
  authors text,
  topics text[] not null default '{}',
  embedding_model text,
  vector halfvec(512),
  fetched_at timestamptz not null default now()
);

create table if not exists marginchat_library_fields (
  id text primary key,
  session_id text not null references marginchat_app_sessions(id) on delete cascade,
  query text not null check (char_length(query) between 2 and 300),
  source text not null default 'pubmed',
  target integer not null check (target between 1 and 5000),
  available integer,
  fetched integer not null default 0,
  regions jsonb not null default '[]',
  laid_out_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists marginchat_library_fields_session_idx
  on marginchat_library_fields (session_id, created_at);

create table if not exists marginchat_library_field_works (
  field_id text not null references marginchat_library_fields(id) on delete cascade,
  work_id text not null references marginchat_library_works(id) on delete cascade,
  rank integer not null,
  x real,
  y real,
  region integer not null default -1,
  primary key (field_id, work_id)
);

-- Line authorship (who wrote each line of a document), projected from the
-- per-revision sidecars the vault service writes beside its history. Like every
-- other projection here, both tables can be rebuilt from cloud storage.

-- One row per saved revision of a document: who saved it and what it came from.
create table if not exists marginchat_document_revisions (
  user_id text not null references marginchat_users(id) on delete cascade,
  document_id text not null,
  revision_key text not null,
  revision_id text not null,
  parent_revision_id text,
  vault_revision bigint not null,
  actor_type text not null check (actor_type in ('human', 'ai', 'agent', 'import', 'system', 'unknown')),
  actor_id text,
  actor_label text,
  source text not null check (source in ('editor', 'ask-ai', 'agent-mode', 'mcp', 'import', 'capture', 'external-sync', 'system', 'backfill')),
  reason text,
  created_at timestamptz not null default now(),
  primary key (user_id, document_id, revision_key)
);

create index if not exists marginchat_document_revisions_recent_idx
  on marginchat_document_revisions(user_id, document_id, vault_revision desc);

-- The current revision's lines only; history comes from the sidecars.
create table if not exists marginchat_line_authorship (
  user_id text not null references marginchat_users(id) on delete cascade,
  document_id text not null,
  block_id text not null,
  line_index integer not null,
  sha256 text not null,
  author_type text not null check (author_type in ('human', 'ai', 'agent', 'import', 'system', 'unknown')),
  author_id text,
  author_label text,
  origin_revision_id text not null,
  primary key (user_id, document_id, block_id, line_index)
);

-- One row per document: the totals search results and the document header show.
create table if not exists marginchat_document_authorship (
  user_id text not null references marginchat_users(id) on delete cascade,
  document_id text not null,
  revision_key text not null,
  revision_id text not null,
  human_lines integer not null default 0,
  ai_lines integer not null default 0,
  agent_lines integer not null default 0,
  import_lines integer not null default 0,
  system_lines integer not null default 0,
  unknown_lines integer not null default 0,
  total_lines integer not null default 0,
  last_actor_type text,
  last_actor_label text,
  updated_at timestamptz not null default now(),
  primary key (user_id, document_id)
);

-- A refunded or disputed Stripe payment takes back the credit it bought.
alter table marginchat_billing_ledger
  drop constraint if exists marginchat_billing_ledger_entry_type_check;
alter table marginchat_billing_ledger
  add constraint marginchat_billing_ledger_entry_type_check check (
    entry_type in ('stripe_credit_purchase', 'stripe_subscription_credit', 'hosted_request', 'hosted_request_refund', 'stripe_payment_reversal')
  );
-- Finds the credits a refunded PaymentIntent paid for.
create index if not exists marginchat_billing_ledger_payment_intent_idx
  on marginchat_billing_ledger ((metadata->>'paymentIntentId')) where metadata ? 'paymentIntentId';
create index if not exists marginchat_billing_ledger_payment_intents_idx
  on marginchat_billing_ledger using gin ((metadata->'paymentIntentIds')) where metadata ? 'paymentIntentIds';

-- Flashcards (thread "Add Anki-style flashcards"). The card's words live in the
-- user's documents; these rows are a copy so every device can study without
-- opening the documents, plus every answer ever given. Reviews are only added,
-- never changed, so a card's schedule can always be replayed from them.

create table if not exists marginchat_flashcards (
  user_id text not null references marginchat_users(id) on delete cascade,
  card_id text not null,
  doc_id text not null,
  doc_title text not null default '',
  kind text not null check (kind in ('basic', 'reverse', 'cloze')),
  front text not null,
  back text not null,
  cloze integer,
  source text,
  ordinal integer not null default 0,
  history_from jsonb not null default '[]'::jsonb,
  removed boolean not null default false,
  suspended boolean not null default false,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  seq bigserial not null,
  primary key (user_id, card_id)
);

create index if not exists marginchat_flashcards_seq_idx on marginchat_flashcards(user_id, seq);

create table if not exists marginchat_flashcard_reviews (
  user_id text not null references marginchat_users(id) on delete cascade,
  review_id text not null,
  card_id text not null,
  rating smallint not null check (rating between 1 and 4),
  reviewed_at timestamptz not null,
  duration_ms integer,
  received_at timestamptz not null default now(),
  seq bigserial not null,
  primary key (user_id, review_id)
);

create index if not exists marginchat_flashcard_reviews_seq_idx on marginchat_flashcard_reviews(user_id, seq);
create index if not exists marginchat_flashcard_reviews_card_idx on marginchat_flashcard_reviews(user_id, card_id);

-- Ratchet claim checks (docs/ratchet-in-margin-chat-design.md §6). The claims
-- found in a document and their verdicts, kept private to the account: nothing
-- here is written into the document. Each check replaces the document's claims,
-- so a re-check never leaves a verdict the latest check didn't give. Anchors and
-- citations are line hashes, matched against the vault when they are shown.

create table if not exists marginchat_ratchet_claims (
  user_id text not null references marginchat_users(id) on delete cascade,
  doc_id text not null,
  claim_id text not null,
  run_id text not null,
  verdict text not null check (verdict in ('supported', 'unsupported', 'contradicted', 'stale', 'insufficient-evidence')),
  claim jsonb not null,
  created_at timestamptz not null,
  verdict_at timestamptz not null,
  primary key (user_id, doc_id, claim_id)
);

-- One receipt per check, newest kept per document for the claims view.
create table if not exists marginchat_ratchet_runs (
  user_id text not null references marginchat_users(id) on delete cascade,
  doc_id text not null,
  run_id text not null,
  receipt jsonb not null,
  finished_at timestamptz not null,
  primary key (user_id, run_id)
);

create index if not exists marginchat_ratchet_runs_doc_idx on marginchat_ratchet_runs(user_id, doc_id, finished_at desc);

-- How each person has set up their interface (thread "Simplify Margin Chat with
-- opt-in features"): which features are on, theme, editor and AI-look choices.
-- One small JSON object per account so every device opens the same way. Keys are
-- the client's own setting names; values are the strings it saves.

create table if not exists marginchat_interface_settings (
  user_id text primary key references marginchat_users(id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Language learning: what a person knows about each word or phrase they meet
-- while reading in a language they're learning. One row per person, language
-- and term (lowercased; a phrase has spaces). The newest change wins, so two
-- devices can both rate words and merge.

create table if not exists marginchat_language_terms (
  user_id text not null references marginchat_users(id) on delete cascade,
  language text not null,
  term_key text not null,
  meaning text not null default '',
  status smallint not null check (status between -1 and 5),
  tags jsonb not null default '[]'::jsonb,
  doc_ids jsonb not null default '[]'::jsonb,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  seq bigserial not null,
  primary key (user_id, language, term_key)
);

create index if not exists marginchat_language_terms_seq_idx on marginchat_language_terms(user_id, seq);

-- Sign-in, sign-up and password-reset attempts counted in Postgres (thread "Get Margin
-- Chat ready for launch"). Counters kept in each server's memory were per Vercel
-- instance, so an attacker spread across instances was never really capped. One row
-- per limit, hashed key (never a raw email or address) and short time slot; rows
-- older than a day are pruned as new attempts are recorded.

create table if not exists marginchat_rate_limit_hits (
  bucket text not null,
  key_hash text not null,
  slot_start timestamptz not null,
  hits integer not null default 0 check (hits >= 0),
  primary key (bucket, key_hash, slot_start)
);

create index if not exists marginchat_rate_limit_hits_slot_idx
  on marginchat_rate_limit_hits (slot_start);

-- Language lookup: dictionary senses and machine translations fetched for a
-- tapped word, shared by everyone, so a repeat lookup needs no outside request.
-- Wiktionary rows are refetched after 30 days, machine translations after 90.

create table if not exists marginchat_lookup_cache (
  source text not null,
  src_lang text not null,
  tgt_lang text not null,
  term text not null,
  payload jsonb not null,
  fetched_at timestamptz not null default now(),
  primary key (source, src_lang, tgt_lang, term)
);

-- Where a saved meaning came from: 'user', 'wiktionary', 'google', 'deepl' or 'ai'. Empty for older rows.
alter table marginchat_language_terms add column if not exists meaning_source text not null default '';

-- Confirming the email address at sign-up (thread "Get Margin Chat ready for launch").
-- People still get in at once; the link only records that the address is theirs, so a
-- typo is caught before they need a password reset, and later free allowances can
-- require it. Changing the email clears it until the new address is confirmed.

alter table marginchat_users
  add column if not exists email_verified_at timestamptz;

create table if not exists marginchat_email_verification_tokens (
  token_hash text primary key,
  user_id text not null references marginchat_users(id) on delete cascade,
  email text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists marginchat_email_verification_tokens_user_idx
  on marginchat_email_verification_tokens (user_id);

-- Language courses: what a learner studies in a language and how far they've got.
-- Mini stories shipped with the app live in the code; the lessons stored here are
-- the learner's own (made from a document, pasted text or generated for them).
-- How well each word is known stays in marginchat_language_terms (0031), so a
-- word known in one lesson is known in every lesson and document.

create table if not exists marginchat_learning_profiles (
  user_id text not null references marginchat_users(id) on delete cascade,
  lang text not null,
  native_lang text not null default 'en',
  level text not null default 'A1' check (level in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  daily_goal_words integer not null default 20 check (daily_goal_words between 0 and 100000),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, lang)
);

create table if not exists marginchat_courses (
  id text primary key,
  owner_user_id text references marginchat_users(id) on delete cascade,
  lang text not null,
  title text not null,
  description text not null default '',
  level text not null default 'A1',
  kind text not null check (kind in ('mini_stories', 'guided', 'user')),
  document_id text,
  cover_url text,
  tags jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists marginchat_courses_owner_idx on marginchat_courses(owner_user_id, lang);

create table if not exists marginchat_lessons (
  id text primary key,
  owner_user_id text not null references marginchat_users(id) on delete cascade,
  course_id text references marginchat_courses(id) on delete cascade,
  lang text not null,
  pos integer not null default 0,
  title text not null,
  level text not null default 'A1',
  source text not null check (source in ('generated', 'document', 'import')),
  document_id text,
  -- A fingerprint of the document text the lesson was made from, to notice when it changes.
  source_hash text,
  body text not null,
  tokens jsonb not null,
  -- The lesson's distinct words, so the library can say what share of them are new without reading every token.
  norms jsonb not null default '[]'::jsonb,
  word_count integer not null,
  unique_word_count integer not null,
  variant text check (variant in ('a', 'b', 'qa')),
  story_group text,
  simplified_from text,
  translation text,
  audio_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists marginchat_lessons_owner_idx on marginchat_lessons(owner_user_id, lang, course_id, pos);
create index if not exists marginchat_lessons_document_idx on marginchat_lessons(owner_user_id, document_id) where document_id is not null;

-- Course and lesson ids here are either a stored row's id or a shipped course's id (like de-ms-01-a), so they aren't foreign keys.
create table if not exists marginchat_course_enrollments (
  user_id text not null references marginchat_users(id) on delete cascade,
  course_id text not null,
  lang text not null,
  enrolled_at timestamptz not null default now(),
  last_lesson_id text,
  primary key (user_id, course_id)
);

create table if not exists marginchat_lesson_progress (
  user_id text not null references marginchat_users(id) on delete cascade,
  lesson_id text not null,
  lang text not null,
  status text not null default 'in_progress' check (status in ('not_started', 'in_progress', 'completed')),
  percent integer not null default 0 check (percent between 0 and 100),
  last_token_index integer not null default 0,
  read_count integer not null default 0,
  seconds integer not null default 0,
  opened_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);
create index if not exists marginchat_lesson_progress_opened_idx on marginchat_lesson_progress(user_id, lang, opened_at desc);

create table if not exists marginchat_learning_events (
  id bigserial primary key,
  user_id text not null references marginchat_users(id) on delete cascade,
  lang text not null,
  type text not null check (type in ('words_read', 'words_known', 'meanings_saved', 'reader_seconds', 'lesson_completed', 'reviewed')),
  lesson_id text,
  count integer not null default 1,
  at timestamptz not null default now()
);
create index if not exists marginchat_learning_events_idx on marginchat_learning_events(user_id, lang, at);

-- The sentence a word was saved from, and its review schedule (an FSRS card) once it has a meaning.
alter table marginchat_language_terms add column if not exists fragment text not null default '';
alter table marginchat_language_terms add column if not exists srs jsonb;
alter table marginchat_language_terms add column if not exists srs_due_at timestamptz;
create index if not exists marginchat_language_terms_due_idx on marginchat_language_terms(user_id, language, srs_due_at) where srs_due_at is not null;

-- People can bring their own keys for web search, translation and read-aloud voices too,
-- so the desktop app without an account (and any plan) has every feature.
alter table marginchat_user_api_keys
  drop constraint if exists marginchat_user_api_keys_provider_check;
alter table marginchat_user_api_keys
  add constraint marginchat_user_api_keys_provider_check check (
    provider in ('openai', 'anthropic', 'gemini', 'huggingface', 'xai', 'meta', 'tavily', 'deepl', 'google_translate', 'azure_speech')
  );

-- Signing up on the web starts a free trial with a card (Cloud or Cloud + AI). Accounts made before
-- this keep using the web as they did; new ones pick a plan first. The desktop app needs no account.
alter table marginchat_users
  add column if not exists web_plan_required boolean not null default false;
-- A Cloud + AI trial comes with a small hosted AI allowance, once per account.
alter table marginchat_billing_ledger
  drop constraint if exists marginchat_billing_ledger_entry_type_check;
alter table marginchat_billing_ledger
  add constraint marginchat_billing_ledger_entry_type_check check (
    entry_type in ('stripe_credit_purchase', 'stripe_subscription_credit', 'hosted_request', 'hosted_request_refund', 'stripe_payment_reversal', 'trial_credit')
  );
create unique index if not exists marginchat_billing_ledger_trial_credit_idx
  on marginchat_billing_ledger (user_id) where entry_type = 'trial_credit';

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

-- The app checks model IDs against its own catalog (server/lib/backendModels.mjs),
-- so the database no longer lists every model by name. The old lists stopped at
-- the October catalog: saving a workspace whose chat or default used a model added
-- since then (GPT-6.3 Astra, Claude Fable 5.2, Qwen4 35B ...) failed on these
-- checks. The database still requires a model for every chat, and Auto
-- ('smart-routing') only under Automatic. Only check constraints change; no row is
-- changed or removed.

alter table marginchat_app_sessions
  drop constraint if exists app_sessions_default_model_id_check;
alter table marginchat_app_sessions
  add constraint app_sessions_default_model_id_check check (
    (default_service_id is null and default_model_id is null)
    or (default_service_id = 'backend-services' and default_model_id = 'smart-routing')
    or (
      default_service_id <> 'backend-services'
      and default_model_id <> 'smart-routing'
      and char_length(default_model_id) between 1 and 200
    )
  );

alter table marginchat_conversations
  drop constraint if exists conversations_model_id_check;
alter table marginchat_conversations
  add constraint conversations_model_id_check check (
    (service_id = 'backend-services' and model_id = 'smart-routing')
    or (
      service_id <> 'backend-services'
      and model_id <> 'smart-routing'
      and char_length(model_id) between 1 and 200
    )
  );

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
