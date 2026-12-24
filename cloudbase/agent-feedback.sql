-- LH-006/007 additive migration. Run only as the trusted SQL-console owner.
-- No deployment, evaluator, media storage, or automatic admin bootstrap.
begin;
create schema if not exists agent_feedback_private;
revoke all on schema agent_feedback_private from public, anon, authenticated;

create table if not exists public.agent_feedback_admins (
  user_id varchar(64) primary key,
  granted_at timestamptz not null default clock_timestamp()
);
-- Empty is valid. Existing unbound grants must be reviewed by the owner, not inferred.
alter table public.agent_feedback_admins
  add column if not exists bound_email text,
  add column if not exists registered_at timestamptz,
  add column if not exists signup_project text,
  add column if not exists signup_event_at timestamptz;
do $$ begin
  if (select count(*) from public.agent_feedback_admins) > 1 or exists (
    select 1 from public.agent_feedback_admins where bound_email is null or registered_at is null
  ) then raise exception 'ADMIN_BINDING_REVIEW_REQUIRED'; end if;
end $$;
alter table public.agent_feedback_admins
  alter column bound_email set not null,
  alter column registered_at set not null;
create unique index if not exists agent_feedback_single_admin on public.agent_feedback_admins ((true));

-- Server-only identity check, shared by enrollment and every privileged request.
-- CloudBase IDs can be numeric; keep the exact text rather than casting to a JS number.
create or replace function agent_feedback_private.binding_is_current(
  expected_uid text, expected_email text, expected_created timestamptz,
  attested_project text, attested_at timestamptz
) returns boolean language sql stable set search_path = pg_catalog as $$
  select expected_email = lower(btrim(expected_email)) and expected_email <> ''
    and expected_uid <> '' and count(*) = 1 and count(*) filter (
      where a.id::text = expected_uid and a.created_at = expected_created
      and (a.email_verified is true or (
        a.email_verified is null and attested_project <> '' and a.project = attested_project
        and a.register_info->>'client_id' = attested_project
        and attested_at between a.created_at and a.created_at + interval '2 seconds'
        and a.updated_at = a.created_at and a.status is null
        and nullif(a.phone_number,'') is null and nullif(a.username,'') is null
        and a.password_updated_at is null and a.providers is null
        and not exists (select 1 from auth.identity i where i.sub = a.id::text)
      ))
    ) = 1
  from auth.users a where lower(btrim(a.email)) = expected_email
$$;
create or replace function agent_feedback_private.check_binding() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'UPDATE' then raise exception 'ADMIN_REVOKE_FIRST'; end if;
  -- Optional owner attestation for a reviewed email-only CloudBase signup. The
  -- source audit expires; validate it on INSERT, never trust a client flag.
  if new.signup_project is not null or new.signup_event_at is not null then
    if (select count(*) from auth.audit_log_entries l join auth.users a on a.id::text = l.user_id
         where l.user_id = new.user_id and l.project = new.signup_project and l.client_id = l.project
           and l.created_at = new.signup_event_at and l.action = 5 and l.meta->>'from' = 'SignUp'
           and a.email_verified is null and a.last_login between a.created_at and a.created_at + interval '2 seconds') <> 1
    then raise exception 'ADMIN_SIGNUP_NOT_CONFIRMED'; end if;
  end if;
  if agent_feedback_private.binding_is_current(new.user_id,new.bound_email,new.registered_at,new.signup_project,new.signup_event_at) is not true then
    raise exception 'ADMIN_IDENTITY_NOT_VERIFIED';
  end if;
  return new;
end $$;
drop trigger if exists check_admin_binding on public.agent_feedback_admins;
create trigger check_admin_binding before insert or update on public.agent_feedback_admins
  for each row execute function agent_feedback_private.check_binding();
create table if not exists public.agent_feedback (
  owner_id varchar(64) not null,
  id text not null,
  payload jsonb not null check (octet_length(payload::text) <= 16384),
  status text not null default 'submitted' check (status in ('submitted','reviewed','rejected')),
  created_at timestamptz not null default clock_timestamp(),
  reviewed_by varchar(64),
  reviewed_at timestamptz,
  aggregate_consent boolean not null default false,
  aggregate_consented_at timestamptz,
  primary key (owner_id, id),
  unique (id)
);
alter table public.agent_feedback
  add column if not exists aggregate_consent boolean not null default false,
  add column if not exists aggregate_consented_at timestamptz;
create table if not exists public.agent_dashboard_control (
  singleton boolean primary key default true check (singleton),
  dashboard_enabled boolean not null default false,
  activity_enabled_from date,
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.agent_dashboard_control add column if not exists usage_enabled boolean not null default false;
insert into public.agent_dashboard_control(singleton) values (true) on conflict (singleton) do nothing;
create table if not exists public.agent_daily_activity (
  user_id varchar(64) not null,
  day date not null,
  page text not null check (page in ('home','learning','news','sessions','settings','community','other')),
  primary key (user_id,day,page)
);
create table if not exists public.agent_release_candidates (
  id text primary key,
  owner_id varchar(64) not null,
  candidate jsonb not null check (octet_length(candidate::text) <= 1048576),
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists public.agent_release_audit (
  id bigint generated always as identity primary key,
  candidate_id text not null references public.agent_release_candidates(id),
  actor_id varchar(64) not null,
  action text not null,
  old_state text,
  new_state text not null,
  recorded_at timestamptz not null default clock_timestamp(),
  details jsonb not null default '{}'
);
-- No client policies: default-deny RLS plus no direct SELECT/DML privileges.
-- Definer owner bypasses RLS, so every public RPC explicitly authenticates/authorizes.
alter table public.agent_feedback_admins enable row level security;
alter table public.agent_feedback enable row level security;
alter table public.agent_release_candidates enable row level security;
alter table public.agent_release_audit enable row level security;
alter table public.agent_dashboard_control enable row level security;
alter table public.agent_daily_activity enable row level security;
revoke all on public.agent_feedback_admins, public.agent_feedback,
  public.agent_release_candidates, public.agent_release_audit, public.agent_dashboard_control,
  public.agent_daily_activity from public, anon, authenticated;
revoke all on sequence public.agent_release_audit_id_seq from public, anon, authenticated;

create or replace function agent_feedback_private.require_user() returns varchar
language plpgsql set search_path = pg_catalog as $$
declare u varchar(64) := auth.uid();
begin
  if u is null or u = '' then raise exception 'AUTH_REQUIRED'; end if;
  return u;
end $$;
create or replace function agent_feedback_private.require_admin() returns varchar
language plpgsql set search_path = pg_catalog as $$
declare u varchar(64) := agent_feedback_private.require_user();
begin
  if not exists (select 1 from public.agent_feedback_admins where user_id = u
    and agent_feedback_private.binding_is_current(user_id,bound_email,registered_at,signup_project,signup_event_at) is true) then
    raise exception 'ADMIN_REQUIRED';
  end if;
  return u;
end $$;
create or replace function agent_feedback_private.require_dashboard() returns void
language plpgsql set search_path = pg_catalog as $$
begin
  if not coalesce((select dashboard_enabled from public.agent_dashboard_control where singleton), false) then
    raise exception 'ADMIN_DASHBOARD_DISABLED';
  end if;
end $$;
create or replace function public.agent_activity_record(p_page text) returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare u varchar(64) := agent_feedback_private.require_user(); page_key text := case when p_page in ('home','learning','news','sessions','settings','community') then p_page else 'other' end;
begin
  perform agent_feedback_private.require_dashboard();
  if (select activity_enabled_from from public.agent_dashboard_control where singleton) is null
    or (now() at time zone 'Asia/Shanghai')::date < (select activity_enabled_from from public.agent_dashboard_control where singleton) then
    raise exception 'ACTIVITY_DISABLED';
  end if;
  insert into public.agent_daily_activity(user_id,day,page)
    values (u,(now() at time zone 'Asia/Shanghai')::date,page_key) on conflict do nothing;
  return jsonb_build_object('recorded',true);
end $$;
create or replace function public.agent_admin_activity(p_days integer default 30) returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare u varchar(64) := agent_feedback_private.require_admin(); start_day date; today date := (now() at time zone 'Asia/Shanghai')::date; result jsonb;
begin
  perform agent_feedback_private.require_dashboard();
  if p_days is null or p_days < 1 or p_days > 90 then raise exception 'INVALID_WINDOW'; end if;
  start_day := greatest(today - (p_days - 1), coalesce((select activity_enabled_from from public.agent_dashboard_control where singleton), today + 1));
  if start_day > today then result := '[]'::jsonb;
  else
    select coalesce(jsonb_agg(jsonb_build_object('day',d.day::date,'active',coalesce(a.active,0),'byPage',coalesce(p.by_page,'{}'::jsonb)) order by d.day),'[]'::jsonb)
      into result
    from generate_series(start_day,today,interval '1 day') as d(day)
    left join (select day,count(distinct user_id)::bigint active from public.agent_daily_activity
      where day between start_day and today group by day) a on a.day = d.day::date
    left join (select day,jsonb_object_agg(page,page_count) by_page from (
        select day,page,count(distinct user_id)::bigint page_count from public.agent_daily_activity
        where day between start_day and today group by day,page
      ) page_rows group by day) p on p.day = d.day::date;
  end if;
  return jsonb_build_object('rows',result,'coverageStart',nullif((select activity_enabled_from from public.agent_dashboard_control where singleton),null),'windowDays',p_days,
    'note','服务端认证 UID 日级去重，只返回日期和汇总；未登录不记录');
end $$;
create or replace function public.agent_feedback_access() returns boolean
language plpgsql security definer set search_path = pg_catalog as $$
begin
  perform agent_feedback_private.require_admin();
  return true;
exception when raise_exception then return false;
end $$;
revoke all on function public.agent_feedback_access() from public, anon, authenticated;
grant execute on function public.agent_feedback_access() to authenticated;
-- Exact keys (including required keys); no unknown fields survive sanitization.
create or replace function agent_feedback_private.exact_keys(v jsonb, keys text[]) returns boolean
language sql immutable set search_path = pg_catalog as $$
  select case when jsonb_typeof(v) = 'object' then
    v ?& keys and (v - keys) = '{}'::jsonb else false end
$$;
create or replace function agent_feedback_private.valid_text(v jsonb, lo integer, hi integer) returns boolean
language sql immutable set search_path = pg_catalog as $$
  select coalesce(jsonb_typeof(v) = 'string' and char_length(v #>> '{}') between lo and hi
    and (v #>> '{}') !~* '(data:|blob:|;base64,)', false)
$$;
create or replace function agent_feedback_private.valid_id(v jsonb) returns boolean
language sql immutable set search_path = pg_catalog as $$
  select coalesce(jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^[A-Za-z0-9_.:-]{1,100}$', false)
$$;
create or replace function agent_feedback_private.valid_time(v jsonb) returns boolean
language sql immutable set search_path = pg_catalog as $$
  select case when jsonb_typeof(v) = 'number' then (v #>> '{}')::numeric between 0 and 9007199254740991 else false end
$$;
create or replace function agent_feedback_private.validate_payload(p jsonb) returns void
language plpgsql set search_path = pg_catalog as $$
declare f jsonb; k text; title jsonb; allowed text[] := array['rating','reason','note','excerpt','context','sourceTitles'];
begin
  if p is null or octet_length(p::text) > 16384 or not agent_feedback_private.exact_keys(p,
    array['schema','id','sessionId','spec','at','fields','material','consent']) then
    raise exception 'INVALID_FEEDBACK_PAYLOAD';
  end if;
  if p->>'schema' is distinct from 'lh-quality-feedback/1'
    or not agent_feedback_private.valid_id(p->'id')
    or not (p->'sessionId' = '""'::jsonb or agent_feedback_private.valid_id(p->'sessionId'))
    or not agent_feedback_private.valid_text(p->'spec',1,100)
    or not agent_feedback_private.valid_time(p->'at') then raise exception 'INVALID_FEEDBACK_PAYLOAD'; end if;
  if jsonb_typeof(p->'fields') is distinct from 'array' or jsonb_typeof(p->'material') is distinct from 'object'
    or not agent_feedback_private.exact_keys(p->'consent',array['confirmed','previewId','fields']) then
    raise exception 'QUALITY_CONSENT_MISMATCH';
  end if;
  if p#>'{consent,confirmed}' is distinct from 'true'::jsonb
    or p#>'{consent,previewId}' is distinct from p->'id'
    or p#>'{consent,fields}' is distinct from p->'fields'
    or jsonb_array_length(p->'fields') > 6 then raise exception 'QUALITY_CONSENT_MISMATCH'; end if;
  if (select count(*) <> count(distinct value) from jsonb_array_elements(p->'fields')) then
    raise exception 'INVALID_SHARED_FIELD';
  end if;
  for f in select value from jsonb_array_elements(p->'fields') loop
    if jsonb_typeof(f) <> 'string' or not ((f #>> '{}') = any(allowed)) then raise exception 'INVALID_SHARED_FIELD'; end if;
  end loop;
  if not agent_feedback_private.exact_keys(p->'material',array(select jsonb_array_elements_text(p->'fields'))) then
    raise exception 'QUALITY_CONSENT_MISMATCH';
  end if;
  for k, f in select key, value from jsonb_each(p->'material') loop
    if k = 'rating' then
      if f not in ('"up"'::jsonb,'"down"'::jsonb) then raise exception 'INVALID_RATING'; end if;
    elsif k = 'sourceTitles' then
      if jsonb_typeof(f) <> 'array' then raise exception 'INVALID_SOURCE_TITLES'; end if;
      if jsonb_array_length(f) > 8 then raise exception 'INVALID_SOURCE_TITLES'; end if;
      for title in select value from jsonb_array_elements(f) loop
        if not agent_feedback_private.valid_text(title,0,120) then raise exception 'INVALID_SOURCE_TITLES'; end if;
      end loop;
    elsif not agent_feedback_private.valid_text(f,0,case when k = 'excerpt' then 1000 else 600 end) then
      raise exception 'INVALID_SHARED_TEXT';
    end if;
  end loop;
end $$;

create or replace function public.agent_feedback_submit(p_payload jsonb, p_aggregate_consent boolean) returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare u varchar(64) := agent_feedback_private.require_user();
begin
  perform agent_feedback_private.validate_payload(p_payload);
  if coalesce(p_aggregate_consent,false) then
    perform agent_feedback_private.require_dashboard();
    if not (p_payload->'fields' ? 'rating') or not (p_payload->'fields' ? 'reason')
      or p_payload#>>'{material,rating}' not in ('up','down')
      or p_payload#>>'{material,reason}' not in ('事实错误','忽略材料','引用错误','其他') then
      raise exception 'AGGREGATE_FIELDS_REQUIRED';
    end if;
  end if;
  -- Plain INSERT, not upsert: an old/in-flight submit cannot overwrite existing consent.
  insert into public.agent_feedback(owner_id,id,payload,aggregate_consent,aggregate_consented_at)
    values (u,p_payload->>'id',p_payload,coalesce(p_aggregate_consent,false),
      case when coalesce(p_aggregate_consent,false) then clock_timestamp() else null end);
  return jsonb_build_object('id',p_payload->>'id','status','submitted');
end $$;
create or replace function public.agent_feedback_submit(p_payload jsonb) returns jsonb
language sql security definer set search_path = pg_catalog as $$
  select public.agent_feedback_submit(p_payload,false)
$$;
create or replace function public.agent_feedback_list() returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare u varchar(64) := agent_feedback_private.require_user(); result jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(f) - 'owner_id' - 'reviewed_by' order by f.created_at desc),'[]'::jsonb)
    into result from public.agent_feedback f where f.owner_id = u;
  return jsonb_build_object('feedback',result);
end $$;
create or replace function public.agent_feedback_delete(p_id text) returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare u varchar(64) := agent_feedback_private.require_user();
begin
  -- Per-row ownership, even for admins; no media/evaluation sample tables exist here.
  delete from public.agent_feedback where id = p_id and owner_id = u;
  if not found then raise exception 'FEEDBACK_NOT_FOUND'; end if;
  return jsonb_build_object('id',p_id,'deleted',true);
end $$;
create or replace function public.agent_feedback_revoke_aggregate(p_id text) returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare u varchar(64) := agent_feedback_private.require_user();
begin
  update public.agent_feedback set aggregate_consent = false, aggregate_consented_at = null
    where id = p_id and owner_id = u;
  if not found then raise exception 'FEEDBACK_NOT_FOUND'; end if;
  return jsonb_build_object('id',p_id,'aggregateConsent',false);
end $$;
create or replace function public.agent_feedback_admin_list() returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare u varchar(64) := agent_feedback_private.require_admin(); result jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(f) - 'owner_id' - 'reviewed_by' order by f.created_at desc),'[]'::jsonb) into result from public.agent_feedback f;
  return jsonb_build_object('feedback',result);
end $$;
create or replace function public.agent_feedback_review(p_id text, p_status text) returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare u varchar(64) := agent_feedback_private.require_admin();
begin
  if p_status is null or p_status not in ('reviewed','rejected') then raise exception 'INVALID_FEEDBACK_STATUS'; end if;
  update public.agent_feedback set status = p_status, reviewed_by = u, reviewed_at = clock_timestamp() where id = p_id;
  if not found then raise exception 'FEEDBACK_NOT_FOUND'; end if;
  return jsonb_build_object('id',p_id,'status',p_status);
end $$;
create or replace function public.agent_admin_usage(p_days integer default 30) returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare u varchar(64) := agent_feedback_private.require_admin(); result jsonb;
begin
  if (select usage_enabled from public.agent_dashboard_control where singleton) is not true then
    raise exception 'ADMIN_USAGE_DISABLED';
  end if;
  if p_days is null or p_days < 1 or p_days > 90 then raise exception 'INVALID_WINDOW'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('day',day,'feat',feat,'calls',calls,'tin',tin,'tout',tout,'cost_micro',cost_micro)
    order by day,feat),'[]'::jsonb) into result
  from (select day,feat,sum(calls)::bigint calls,sum(tin)::bigint tin,sum(tout)::bigint tout,sum(cost_micro)::bigint cost_micro
    from public.ai_usage where day >= (now() at time zone 'Asia/Shanghai')::date - (p_days - 1)
      and day <= (now() at time zone 'Asia/Shanghai')::date group by day,feat) q;
  return jsonb_build_object('rows',result,'source','public.ai_usage','windowDays',p_days,
    'note','日级功能级记账聚合；不含 BYOK/本机模型，不代表供应商账单或成功请求');
end $$;
create or replace function public.agent_feedback_brief(p_days integer default 30) returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare u varchar(64) := agent_feedback_private.require_admin(); up_count bigint; down_count bigint; n bigint; category_counts jsonb;
begin
  perform agent_feedback_private.require_dashboard();
  if p_days is null or p_days < 1 or p_days > 90 then raise exception 'INVALID_WINDOW'; end if;
  -- Only new explicit aggregate consent is eligible. Never return IDs, owners, notes, excerpts or titles.
  select count(*) filter (where payload#>>'{material,rating}'='up'),
         count(*) filter (where payload#>>'{material,rating}'='down'), count(*)
    into up_count,down_count,n
  from public.agent_feedback where aggregate_consent is true and status <> 'rejected'
    and created_at >= ((now() at time zone 'Asia/Shanghai')::date - (p_days - 1))::timestamp at time zone 'Asia/Shanghai'
    and created_at < ((now() at time zone 'Asia/Shanghai')::date + 1)::timestamp at time zone 'Asia/Shanghai'
    and payload#>>'{material,rating}' in ('up','down')
    and payload#>>'{material,reason}' in ('事实错误','忽略材料','引用错误','其他');
  if n = 0 then return jsonb_build_object('brief',null,'samples',0,'windowDays',p_days,
    'note','没有符合条件且仍有效的独立汇总授权反馈'); end if;
  select coalesce(jsonb_object_agg(reason,jsonb_build_object('up',up,'down',down,'samples',up+down)),'{}'::jsonb)
    into category_counts from (
      select payload#>>'{material,reason}' reason,
        count(*) filter (where payload#>>'{material,rating}'='up')::bigint up,
        count(*) filter (where payload#>>'{material,rating}'='down')::bigint down
      from public.agent_feedback where aggregate_consent is true and status <> 'rejected'
        and created_at >= ((now() at time zone 'Asia/Shanghai')::date - (p_days - 1))::timestamp at time zone 'Asia/Shanghai'
        and created_at < ((now() at time zone 'Asia/Shanghai')::date + 1)::timestamp at time zone 'Asia/Shanghai'
        and payload#>>'{material,rating}' in ('up','down')
        and payload#>>'{material,reason}' in ('事实错误','忽略材料','引用错误','其他')
      group by payload#>>'{material,reason}'
    ) category_rows;
  return jsonb_build_object('brief',jsonb_build_object('samples',n,'up',up_count,'down',down_count,
    'categories',category_counts,
    'suggestion',case when down_count >= up_count then '建议优先人工复核负向反馈覆盖的功能与最近变更，再决定是否调整。'
      else '当前正向反馈较多；建议继续观察，并抽查负向反馈对应场景。' end,
    'caveat','这是已授权反馈样本的描述性汇总，不代表全站用户比例，也不是因果结论。'),
    'samples',n,'windowDays',p_days,'note','仅汇总反馈；不含身份、自由文本、来源标题或用户映射');
end $$;
create or replace function public.agent_release_list() returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare u varchar(64) := agent_feedback_private.require_admin(); result jsonb;
begin
  select coalesce(jsonb_agg(candidate order by created_at desc),'[]'::jsonb) into result from public.agent_release_candidates;
  return jsonb_build_object('candidates',result);
end $$;
create or replace function public.agent_release_candidate(p_candidate jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare u varchar(64) := agent_feedback_private.require_admin(); c jsonb; t jsonb;
begin
  if p_candidate is null or octet_length(p_candidate::text) > 16384 or not agent_feedback_private.exact_keys(p_candidate,
    array['schema','id','spec','modelRevision','summary','state','evaluation','rollout','history','productionCredentials']) then
    raise exception 'INVALID_CANDIDATE';
  end if;
  if p_candidate->>'schema' is distinct from 'lh-agent-release/1'
    or not agent_feedback_private.valid_id(p_candidate->'id')
    or not agent_feedback_private.valid_text(p_candidate->'spec',1,100)
    or not agent_feedback_private.valid_text(p_candidate->'modelRevision',1,100)
    or not agent_feedback_private.valid_text(p_candidate->'summary',0,1000)
    or p_candidate->>'state' is distinct from 'candidate'
    or p_candidate->'evaluation' is distinct from 'null'::jsonb
    or p_candidate->'rollout' is distinct from '0'::jsonb
    or p_candidate->'productionCredentials' is distinct from 'false'::jsonb
    or jsonb_typeof(p_candidate->'history') is distinct from 'array' then raise exception 'INVALID_CANDIDATE'; end if;
  if jsonb_array_length(p_candidate->'history') <> 1 then raise exception 'INVALID_CANDIDATE'; end if;
  t := p_candidate#>'{history,0}';
  if not agent_feedback_private.exact_keys(t,array['action','at']) or t->>'action' is distinct from 'candidate'
    or not agent_feedback_private.valid_time(t->'at') then raise exception 'INVALID_CANDIDATE'; end if;
  -- Ignore client history timestamp; all authoritative audit times/actors come from DB.
  c := jsonb_set(p_candidate,'{history}',jsonb_build_array(jsonb_build_object('action','candidate','actorId',u,'at',floor(extract(epoch from clock_timestamp())*1000))));
  insert into public.agent_release_candidates(id,owner_id,candidate) values (c->>'id',u,c);
  insert into public.agent_release_audit(candidate_id,actor_id,action,new_state) values(c->>'id',u,'candidate','candidate');
  return c;
end $$;
create or replace function public.agent_release_advance(p_id text, p_action text, p_options jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare u varchar(64) := agent_feedback_private.require_admin(); c jsonb; s text; n text; r numeric; previous text; entry jsonb;
begin
  -- Intentionally before evaluation parsing: never accept frontend passed/evaluation.
  if p_action = 'evaluate' then raise exception 'EVALUATOR_NOT_CONFIGURED'; end if;
  if p_action = 'approve' then raise exception 'TRUSTED_EVALUATION_REQUIRED'; end if;
  if p_options is null or jsonb_typeof(p_options) <> 'object'
    or (p_options - array['at','evaluation','rollout','previousReleaseId']) <> '{}'::jsonb
    or (p_options ? 'evaluation' and p_options->'evaluation' <> 'null'::jsonb)
    then raise exception 'UNTRUSTED_EVALUATION_OR_OPTIONS'; end if;
  if p_options ? 'at' and not agent_feedback_private.valid_time(p_options->'at') then raise exception 'INVALID_TIME'; end if;
  select candidate into c from public.agent_release_candidates where id = p_id for update;
  if not found then raise exception 'CANDIDATE_NOT_FOUND'; end if;
  s := c->>'state'; n := s;
  if p_action = 'review' and s = 'candidate' then n := 'reviewed';
  elsif p_action = 'reject' and s in ('candidate','reviewed','evaluated','approved') then n := 'rejected';
  elsif p_action = 'canary' and s in ('approved','canary') then
    if jsonb_typeof(p_options->'rollout') is distinct from 'number' then raise exception 'INVALID_ROLLOUT'; end if;
    r := (p_options->>'rollout')::numeric;
    if r <> trunc(r) or r < 1 or r > 99 or r < (c->>'rollout')::numeric then raise exception 'INVALID_ROLLOUT'; end if;
    if not agent_feedback_private.valid_id(p_options->'previousReleaseId') then raise exception 'ROLLBACK_TARGET_REQUIRED'; end if;
    previous := p_options->>'previousReleaseId';
    if previous = p_id or not exists (select 1 from public.agent_release_candidates where id = previous and candidate->>'state' = 'released') then
      raise exception 'INVALID_ROLLBACK_TARGET';
    end if;
    if s = 'canary' and previous is distinct from c->>'previousReleaseId' then raise exception 'ROLLBACK_TARGET_IMMUTABLE'; end if;
    n := 'canary'; c := c || jsonb_build_object('rollout',r,'previousReleaseId',previous);
  elsif p_action = 'release' and s = 'canary' then n := 'released'; c := c || jsonb_build_object('rollout',100);
  elsif p_action = 'rollback' and s in ('canary','released') then
    if not agent_feedback_private.valid_id(c->'previousReleaseId') then raise exception 'ROLLBACK_TARGET_REQUIRED'; end if;
    n := 'rolled_back'; c := c || jsonb_build_object('rollout',0,'rollbackTarget',c->>'previousReleaseId',
      'rollbackNotice','仅回退后续配置，不撤销已执行的数据变更');
  else raise exception 'INVALID_RELEASE_TRANSITION'; end if;
  entry := jsonb_build_object('action',p_action,'actorId',u,'at',floor(extract(epoch from clock_timestamp())*1000));
  c := c || jsonb_build_object('state',n,'history',(c->'history') || jsonb_build_array(entry),'productionCredentials',false);
  update public.agent_release_candidates set candidate = c where id = p_id;
  insert into public.agent_release_audit(candidate_id,actor_id,action,old_state,new_state,details)
    values(p_id,u,p_action,s,n,jsonb_build_object('rollout',c->'rollout','previousReleaseId',c->'previousReleaseId','recordOnly',true));
  return c;
end $$;

-- Helper routines cannot be called through RPC. Admin membership has NO write RPC.
revoke all on all functions in schema agent_feedback_private from public, anon, authenticated;
revoke all on function public.agent_feedback_submit(jsonb), public.agent_feedback_list(),
  public.agent_feedback_delete(text), public.agent_feedback_admin_list(), public.agent_feedback_review(text,text),
  public.agent_release_list(), public.agent_release_candidate(jsonb), public.agent_release_advance(text,text,jsonb)
  from public, anon, authenticated;
revoke all on function public.agent_feedback_submit(jsonb,boolean), public.agent_feedback_revoke_aggregate(text),
  public.agent_admin_usage(integer), public.agent_feedback_brief(integer), public.agent_activity_record(text),
  public.agent_admin_activity(integer) from public, anon, authenticated;
grant execute on function public.agent_feedback_submit(jsonb), public.agent_feedback_list(),
  public.agent_feedback_delete(text), public.agent_feedback_admin_list(), public.agent_feedback_review(text,text),
  public.agent_release_list(), public.agent_release_candidate(jsonb), public.agent_release_advance(text,text,jsonb)
  to authenticated;
grant execute on function public.agent_feedback_submit(jsonb,boolean), public.agent_feedback_revoke_aggregate(text),
  public.agent_admin_usage(integer), public.agent_feedback_brief(integer), public.agent_activity_record(text),
  public.agent_admin_activity(integer) to authenticated;
commit;
