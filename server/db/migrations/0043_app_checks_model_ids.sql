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
