-- =====================================================================
--  Naturub Accessories Egypt – Laboratory Test Results App
--  Supabase database schema  –  version 19
--
--  Run this whole file in: Supabase Dashboard > SQL Editor > New query > Run
--  It is safe to run again: it creates what is missing and upgrades
--  a version 1 database without deleting any data.
-- =====================================================================

-- ---------- 1. User profiles, roles and rights -------------------------
-- Roles (default rights):
--   technician  receive, enter results, edit requirements
--   supervisor  + submit for approval, view summary reports
--   head        + approve / return, manage buyer formats
--   admin       everything, incl. manage users & rights, re-open reports
-- The admin can switch any single right on/off per user (column "rights").
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text,
  role        text not null default 'technician'
              check (role in ('technician','supervisor','head','admin')),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
alter table public.profiles add column if not exists rights jsonb;   -- null = role defaults
alter table public.profiles add column if not exists signature text; -- e-signature image (storage path), set by the administrator

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.has_role(roles text[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and active and role = any(roles));
$$;

-- Default rights of each role (keep in step with ROLE_RIGHTS in app.js)
create or replace function public.role_default(p_role text, p_right text)
returns boolean language sql immutable as $$
  select case p_role
    when 'admin'      then true
    when 'head'       then true      -- Head of Laboratory: full access, like the Administrator
    when 'supervisor' then p_right in ('receive','enter','edit_req','delete_req','submit','reports','specs')
    when 'technician' then p_right in ('receive','enter','edit_req','delete_req')
    else false end;
$$;

-- Does the logged-in user have this right?
create or replace function public.has_right(p_right text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when p.role in ('admin','head') then true          -- always full access
                when p.rights ? p_right then (p.rights->>p_right)::boolean
                else public.role_default(p.role, p_right) end
    from public.profiles p where p.id = auth.uid() and p.active), false);
$$;

-- Only a user with the "users" right may change roles, rights or active
create or replace function public.protect_role()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.role is distinct from old.role or new.active is distinct from old.active
      or new.rights is distinct from old.rights or new.signature is distinct from old.signature)
     and auth.uid() is not null              -- SQL Editor (no user) is allowed
     and not public.has_right('users') then
    raise exception 'Only an administrator can change user rights or signatures';
  end if;
  return new;
end $$;

drop trigger if exists profiles_protect_role on public.profiles;
create trigger profiles_protect_role before update on public.profiles
  for each row execute function public.protect_role();

-- Administrator can set a password for any user (no e-mail needed).
-- It also confirms the user's e-mail so they can sign in at once.
create extension if not exists pgcrypto with schema extensions;

create or replace function public.admin_set_password(p_user uuid, p_password text)
returns void language plpgsql security definer set search_path = public, extensions, auth as $$
begin
  if not public.has_right('users') then
    raise exception 'Only an administrator can set passwords';
  end if;
  if length(coalesce(p_password,'')) < 6 then
    raise exception 'The password must have at least 6 characters';
  end if;
  update auth.users
     set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
         email_confirmed_at = coalesce(email_confirmed_at, now()),
         updated_at = now()
   where id = p_user;
  if not found then raise exception 'User not found'; end if;
end $$;
revoke all on function public.admin_set_password(uuid, text) from public, anon;
grant execute on function public.admin_set_password(uuid, text) to authenticated;

-- E-mail, confirmed and last sign-in of each user, for the Users page (administrator only)
create or replace function public.user_logins()
returns table (id uuid, email text, confirmed boolean, last_sign_in timestamptz)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.has_right('users') then return; end if;
  return query select u.id, u.email::text, u.email_confirmed_at is not null, u.last_sign_in_at from auth.users u;
end $$;
revoke all on function public.user_logins() from public, anon;
grant execute on function public.user_logins() to authenticated;

-- ---------- 2. Buyer report formats (made in the app) ------------------
create table if not exists public.buyer_formats (
  code        text primary key,
  label       text not null,
  data        jsonb not null,          -- sections, tests, requirements
  active      boolean not null default true,
  updated_by  uuid references public.profiles(id) default auth.uid(),
  updated_at  timestamptz not null default now()
);

-- Test methods made in the app (copied from another method and adjusted)
create table if not exists public.test_methods (
  code        text primary key,
  name        text not null,
  data        jsonb not null,          -- category, standard, conditions, result lines
  active      boolean not null default true,
  updated_by  uuid references public.profiles(id) default auth.uid(),
  updated_at  timestamptz not null default now()
);

-- ---------- 3. Samples (one row = one lab report) ---------------------
create sequence if not exists public.report_seq;

create table if not exists public.samples (
  id               uuid primary key default gen_random_uuid(),
  report_no        text unique,
  stage            text not null check (stage in
                     ('sample_room','production','extra_duty_sample',
                      'extra_duty_production','tape_setting')),
  sample_type      text not null check (sample_type in ('Sample','Production')),
  template_code    text not null,
  buyer_name       text,
  customer_name    text,
  job_po           text,
  reference_no     text,
  item_description text,
  color            text,
  priority         text not null default 'Normal' check (priority in ('Normal','Urgent')),
  due_date         date,
  notes            text,
  tests            jsonb not null,
  params           jsonb not null default '{}'::jsonb,
  status           text not null default 'received' check (status in
                     ('received','testing','submitted','approved','returned')),
  overall          text check (overall in ('PASS','FAIL','DATA')),
  remarks          text,
  return_note      text,
  photos           jsonb not null default '[]'::jsonb,
  received_by      uuid references public.profiles(id) default auth.uid(),
  received_at      timestamptz not null default now(),
  tested_by        uuid references public.profiles(id),
  tested_at        timestamptz,
  approved_by      uuid references public.profiles(id),
  approved_at      timestamptz,
  updated_at       timestamptz not null default now()
);
alter table public.samples add column if not exists summary jsonb;   -- counts + failed tests, for reports

alter table public.samples add column if not exists machine_no text;           -- tape setting
alter table public.samples add column if not exists sample_req_no text;        -- Sample Room request no.
alter table public.samples add column if not exists due_at timestamptz;              -- due date & time from the testing TAT
alter table public.samples add column if not exists due_reason text;             -- TAT extension reason (Head / Administrator)
alter table public.samples add column if not exists retest_of text;            -- previous report no. (retest)
alter table public.samples add column if not exists retest_of_id uuid references public.samples(id) on delete set null;
-- Required numbers per stage (checked when a request is received, and when its stage or numbers are changed;
-- older requests made before a field existed can still be edited):
--   Sample Room: Sample request no.     Production Request, Extra Duty – Production: Job + Reference
--   Extra Duty – Sample: Reference      Tape Setting: Job + Reference + Machine
alter table public.samples drop constraint if exists samples_sreq_required;
alter table public.samples drop constraint if exists samples_job_ref_required;
alter table public.samples drop constraint if exists samples_machine_required;

create or replace function public.samples_check_numbers(r public.samples)
returns void language plpgsql as $$
begin
  if r.stage = 'sample_room' and coalesce(r.sample_req_no,'') = '' then
    raise exception 'Sample request no. is required for Sample Room requests'; end if;
  if r.stage in ('production','extra_duty_production','tape_setting') and coalesce(r.job_po,'') = '' then
    raise exception 'Job / PO number is required for this stage'; end if;
  if r.stage in ('production','extra_duty_production','tape_setting','extra_duty_sample') and coalesce(r.reference_no,'') = '' then
    raise exception 'Reference number is required for this stage'; end if;
  if r.stage = 'tape_setting' and coalesce(r.machine_no,'') = '' then
    raise exception 'Machine number is required for Tape Setting'; end if;
end $$;

create index if not exists samples_status_idx on public.samples(status);
create index if not exists samples_stage_idx  on public.samples(stage);
create index if not exists samples_recv_idx   on public.samples(received_at desc);

-- Report number:  NAE + year (26) + request letters + day of the year (001–366) + number that day (001…)
--   e.g. NAE26PR353001 = 1st Production Request received on 19 December 2026 (Egypt time)
--   SR Sample Room · PR Production Request · ES Extra Duty – Sample · EP Extra Duty – Production · TS Tape Setting
create table if not exists public.report_counters (
  day   date primary key,
  last  integer not null default 0
);
alter table public.report_counters enable row level security;   -- only the trigger below uses it

-- the report number follows the received date (a request can be registered later for an earlier date)
drop function if exists public.next_report_no(text);
create or replace function public.next_report_no(p_stage text, p_day date default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  d   date := coalesce(p_day, (now() at time zone 'Africa/Cairo')::date);
  n   integer;
  ltr text := case p_stage
    when 'sample_room' then 'SR' when 'production' then 'PR'
    when 'extra_duty_sample' then 'ES' when 'extra_duty_production' then 'EP'
    when 'tape_setting' then 'TS' else 'XX' end;
begin
  insert into public.report_counters as c (day, last) values (d, 1)
  on conflict (day) do update set last = c.last + 1
  returning c.last into n;
  return 'NAE' || to_char(d, 'YY') || ltr || to_char(d, 'DDD') || lpad(n::text, 3, '0');
end $$;

create or replace function public.samples_before_insert()
returns trigger language plpgsql as $$
begin
  new.received_at := coalesce(new.received_at, now());
  if new.received_at > now() + interval '5 minutes' then
    raise exception 'The received date cannot be in the future';
  end if;
  if new.report_no is null or new.report_no = '' then
    new.report_no := public.next_report_no(new.stage, (new.received_at at time zone 'Africa/Cairo')::date);
  end if;
  new.received_by := coalesce(new.received_by, auth.uid());
  perform public.samples_check_numbers(new);
  return new;
end $$;

drop trigger if exists samples_bi on public.samples;
create trigger samples_bi before insert on public.samples
  for each row execute function public.samples_before_insert();

create or replace function public.samples_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if auth.uid() is null then return new; end if;   -- SQL Editor
  -- only the Head of Laboratory / Administrator change a due date by hand (with a TAT extension reason);
  -- otherwise it may only be recalculated together with a change of the tests or stage
  if new.due_at is distinct from old.due_at and not public.has_role(array['admin','head'])
     and new.tests is not distinct from old.tests and new.stage is not distinct from old.stage then
    raise exception 'Only the Head of Laboratory or the Administrator can change the due date';
  end if;
  if new.due_reason is distinct from old.due_reason and not public.has_role(array['admin','head']) then
    raise exception 'Only the Head of Laboratory or the Administrator can give a TAT extension';
  end if;
  if new.due_reason is distinct from old.due_reason and coalesce(trim(new.due_reason),'') = '' and new.due_at is distinct from old.due_at then
    raise exception 'Enter the TAT extension reason';
  end if;
  if (new.stage, new.job_po, new.reference_no, new.machine_no, new.sample_req_no)
     is distinct from (old.stage, old.job_po, old.reference_no, old.machine_no, old.sample_req_no) then
    perform public.samples_check_numbers(new);    -- registration was edited
  end if;
  if old.status = 'submitted' and new.status = 'submitted' and new.tests is distinct from old.tests
     and not (public.has_right('approve') or public.has_right('reopen')) then
    raise exception 'Report % is waiting for approval – only the Head of the Laboratory can change it', old.report_no;
  end if;
  if old.status = 'approved' and not public.has_right('reopen') then
    raise exception 'Report % is approved and locked', old.report_no;
  end if;
  if new.status in ('approved','returned') and new.status is distinct from old.status
     and not public.has_right('approve') then
    raise exception 'Only the Head of the Laboratory can approve or return reports';
  end if;
  if new.status = 'submitted' and old.status <> 'submitted'
     and not public.has_right('submit') then
    raise exception 'You do not have the right to submit reports for approval';
  end if;
  -- submit / approve: now, or an earlier date & time given by the app (entering past reports);
  -- never in the future, never before the previous step
  if new.status = 'submitted' and old.status <> 'submitted' then
    new.tested_by := auth.uid();
    if new.tested_at is null or new.tested_at > now() + interval '5 minutes' then
      new.tested_at := now();
    elsif new.tested_at < old.received_at - interval '1 minute' then
      raise exception 'The testing date cannot be before the received date';
    end if;
  end if;
  if new.status = 'approved' and old.status <> 'approved' then
    new.approved_by := auth.uid();
    if new.approved_at is null or new.approved_at > now() + interval '5 minutes' then
      new.approved_at := now();
    elsif new.approved_at < coalesce(new.tested_at, old.received_at) - interval '1 minute' then
      raise exception 'The approval date cannot be before the testing date';
    end if;
  end if;
  -- correcting dates later: only the Head of Laboratory / Administrator; dates stay in order and not in the future
  if auth.uid() is not null and not public.has_role(array['admin','head']) and (
       (new.received_at is distinct from old.received_at
        and not (old.status in ('received','testing','returned') and (public.has_right('receive') or public.has_right('edit_req'))))
    or (new.tested_at is distinct from old.tested_at and not (new.status = 'submitted' and old.status <> 'submitted'))
    or (new.approved_at is distinct from old.approved_at and not (new.status = 'approved' and old.status <> 'approved'))) then
    raise exception 'Only the Head of Laboratory or the Administrator can correct dates';
  end if;
  if (new.received_at, new.tested_at, new.approved_at) is distinct from (old.received_at, old.tested_at, old.approved_at) then
    if greatest(new.received_at, new.tested_at, new.approved_at) > now() + interval '5 minutes' then
      raise exception 'Dates cannot be in the future';
    end if;
    if new.tested_at < new.received_at - interval '1 minute' then
      raise exception 'The testing date cannot be before the received date';
    end if;
    if new.approved_at < coalesce(new.tested_at, new.received_at) - interval '1 minute' then
      raise exception 'The approval date cannot be before the testing date';
    end if;
  end if;
  -- received date moved to another day on an open request (Edit registration): new report number for that day
  if new.received_at is distinct from old.received_at and old.status in ('received','testing','returned')
     and new.report_no is not distinct from old.report_no
     and (new.received_at at time zone 'Africa/Cairo')::date <> (old.received_at at time zone 'Africa/Cairo')::date then
    new.report_no := public.next_report_no(new.stage, (new.received_at at time zone 'Africa/Cairo')::date);
  end if;
  return new;
end $$;

drop trigger if exists samples_bu on public.samples;
create trigger samples_bu before update on public.samples
  for each row execute function public.samples_before_update();

-- ---------- 4. Test results ------------------------------------------
create table if not exists public.test_results (
  sample_id   uuid not null references public.samples(id) on delete cascade,
  test_id     text not null,
  req         jsonb not null default '{}'::jsonb,
  value       jsonb,
  verdict     text check (verdict in ('PASS','FAIL','DATA')),
  override    text check (override in ('PASS','FAIL','DATA')),
  comment     text,
  updated_by  uuid references public.profiles(id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  primary key (sample_id, test_id)
);

create or replace function public.results_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare st text;
begin
  select status into st from public.samples where id = coalesce(new.sample_id, old.sample_id);
  if auth.uid() is not null and (
       (st = 'approved'  and not public.has_right('reopen'))
    or (st = 'submitted' and not (public.has_right('approve') or public.has_right('reopen')))) then
    raise exception 'Results are locked: the report is %', st;
  end if;
  if tg_op <> 'DELETE' then
    new.updated_by := coalesce(auth.uid(), new.updated_by);
    new.updated_at := now();
    return new;
  end if;
  return old;
end $$;

drop trigger if exists results_guard_trg on public.test_results;
create trigger results_guard_trg before insert or update or delete on public.test_results
  for each row execute function public.results_guard();

-- ---------- 5. History ----------------------------------------------
create table if not exists public.sample_events (
  id         bigint generated always as identity primary key,
  sample_id  uuid not null references public.samples(id) on delete cascade,
  action     text not null,
  note       text,
  user_id    uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists sample_events_sample_idx on public.sample_events(sample_id);

-- ---------- 6. Row Level Security -----------------------------------
alter table public.profiles      enable row level security;
alter table public.buyer_formats enable row level security;
alter table public.test_methods  enable row level security;
alter table public.samples       enable row level security;
alter table public.test_results  enable row level security;
alter table public.sample_events enable row level security;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active);
$$;

drop policy if exists "profiles read"   on public.profiles;
drop policy if exists "profiles update" on public.profiles;
create policy "profiles read"   on public.profiles for select to authenticated using (true);
create policy "profiles update" on public.profiles for update to authenticated
  using (id = auth.uid() or public.has_right('users'));

drop policy if exists "formats read"  on public.buyer_formats;
drop policy if exists "formats write" on public.buyer_formats;
create policy "formats read"  on public.buyer_formats for select to authenticated using (public.is_staff());
create policy "formats write" on public.buyer_formats for all to authenticated
  using (public.has_right('formats')) with check (public.has_right('formats'));

drop policy if exists "methods read"  on public.test_methods;
drop policy if exists "methods write" on public.test_methods;
create policy "methods read"  on public.test_methods for select to authenticated using (public.is_staff());
create policy "methods write" on public.test_methods for all to authenticated
  using (public.has_right('formats')) with check (public.has_right('formats'));

drop policy if exists "samples read"   on public.samples;
drop policy if exists "samples insert" on public.samples;
drop policy if exists "samples update" on public.samples;
drop policy if exists "samples delete" on public.samples;
create policy "samples read"   on public.samples for select to authenticated using (public.is_staff());
create policy "samples insert" on public.samples for insert to authenticated with check (public.has_right('receive'));
create policy "samples update" on public.samples for update to authenticated
  using (public.has_right('enter') or public.has_right('submit') or public.has_right('approve'));
create policy "samples delete" on public.samples for delete to authenticated using (public.has_role(array['admin','head']));

drop policy if exists "results read"  on public.test_results;
drop policy if exists "results write" on public.test_results;
create policy "results read"  on public.test_results for select to authenticated using (public.is_staff());
create policy "results write" on public.test_results for all to authenticated
  using (public.has_right('enter') or public.has_right('approve')) with check (public.has_right('enter') or public.has_right('approve'));

drop policy if exists "events read"   on public.sample_events;
drop policy if exists "events insert" on public.sample_events;
create policy "events read"   on public.sample_events for select to authenticated using (public.is_staff());
create policy "events insert" on public.sample_events for insert to authenticated with check (public.is_staff());

-- ---------- 7. Photo storage ----------------------------------------
insert into storage.buckets (id, name, public)
values ('specimens', 'specimens', false)
on conflict (id) do nothing;

drop policy if exists "specimens read"   on storage.objects;
drop policy if exists "specimens upload" on storage.objects;
drop policy if exists "specimens delete" on storage.objects;
create policy "specimens read"   on storage.objects for select to authenticated using (bucket_id = 'specimens');
create policy "specimens upload" on storage.objects for insert to authenticated with check (bucket_id = 'specimens' and public.has_right('enter'));
create policy "specimens delete" on storage.objects for delete to authenticated using (bucket_id = 'specimens' and public.has_right('enter'));

-- ---------- 8. Live updates -----------------------------------------
do $$ begin
  alter publication supabase_realtime add table public.samples;
exception when others then null; end $$;

-- ---------- 9. Covered yarn references (covered spandex / rubber) -------
-- Used to calculate fiber composition on specification sheets.
create table if not exists public.yarn_refs (
  id            uuid primary key default gen_random_uuid(),
  code          text not null,          -- e.g. ECN000745
  description   text,                   -- e.g. 560D covered spandex
  fiber         text not null,          -- covering fiber: Polyester, Nylon …
  fiber_pct     numeric not null,
  elastane      text not null,          -- core: Spandex or Rubber
  elastane_pct  numeric not null,
  fiber_desc    text,                   -- e.g. 75D Polyester AI
  elastane_desc text,                   -- e.g. 840D spandex
  notes         text,
  active        boolean not null default true,
  updated_by    uuid references public.profiles(id) default auth.uid(),
  updated_at    timestamptz not null default now()
);
create index if not exists yarn_refs_code_idx on public.yarn_refs(code);

-- first time only: the lab's covered spandex list (C.S_REF_LIST.xlsx)
insert into public.yarn_refs (code, description, fiber, fiber_pct, elastane, elastane_pct, fiber_desc, elastane_desc, notes)
select * from (values
  ('ECN000745','560d spandex','Polyester',62.0,'Spandex',38.0,'75D Polyester','Spandex',null),
  ('ECN000186','','Polyester',42.0,'Rubber',58.0,'Polyester','Rubber',null),
  ('ECN001306','','Polyester',29.0,'Rubber',71.0,'Polyester','Rubber',null),
  ('ECN001535','Same as ECN00305','Polyester',39.0,'Rubber',61.0,'Polyester','Rubber',null),
  ('ECN001547','','Polyester',64.0,'Rubber',36.0,'Polyester','Rubber',null),
  ('ECN001580','','Polyester',39.0,'Rubber',61.0,'Polyester','Rubber','Same code appears twice in the list – check which % is right'),
  ('ECN00305','840d spandex','Polyester',69.0,'Spandex',31.0,'Polyester','Spandex',null),
  ('ECN001528','280D C.S','Nylon',53.0,'Spandex',47.0,'Nylon','Spandex',null),
  ('ECN001661','560D C.S','Polyester',62.0,'Spandex',38.0,'Polyester','Spandex',null),
  ('ECN000455','420D C.S','Polyester',64.0,'Spandex',36.0,'75D Polyester','Spandex',null),
  ('ECN000861','840D C.S','Nylon',42.0,'Spandex',58.0,'70*2 S/Nylon','Spandex',null),
  ('ECN001872','840D C.S','Polyester',47.0,'Spandex',53.0,'75D Poly AI','Spandex',null),
  ('70/70 coverd spandex','','Nylon',75.0,'Spandex',25.0,'Nylon','Spandex',null),
  ('840D c/spandex (ECN000536)','','Polyester',58.0,'Spandex',42.0,'Polyester','Spandex',null),
  ('ECN0002157','','Polyester',63.0,'Spandex',37.0,'150D Polyester','840 spnadex',null),
  ('ECN000536','','Polyester',60.0,'Spandex',40.0,'150D Polyester AI','840 spnadex',null),
  ('ECN000701','','Nylon',54.8,'Spandex',45.2,'Nylon AI','560 Spandex',null),
  ('ECN000304','','Polyester',62.5,'Rubber',37.5,'polyester AI','Rubber',null),
  ('70/40 covered spandex','','Nylon',68.0,'Spandex',32.0,'Nylon','Spandex',null),
  ('ECN002267','','Polyester',42.0,'Rubber',58.0,'polyester AI','Rubber',null),
  ('ECN002280','','Singla AI',49.4,'Spandex',50.6,'Singla AI','Spandex','Same code appears twice in the list – check which % is right'),
  ('ECN002315','','Polyester',64.0,'Spandex',36.0,'Polyester','Spandex',null),
  ('ECN002403','','Nylon',43.0,'Spandex',57.0,'Nylon','Spandex',null),
  ('ECN002280','','Nylon',40.0,'Spandex',60.0,'Nylon','Spandex','Same code appears twice in the list – check which % is right'),
  ('ECN002271','','Nylon',44.0,'Spandex',56.0,'Nylon','Spandex',null),
  ('ECN002409','','Nylon',33.0,'Rubber',67.0,'Nylon','Rubbar',null),
  ('ECN002494','','Polyester',64.0,'Spandex',36.0,'Polyester','Spandex',null),
  ('ECN002519','','Polyester',53.17,'Spandex',46.83,'Polyester','Spandex',null),
  ('ECN002663','','Polyester',36.0,'Rubber',64.0,'Polyester','Rubber',null),
  ('ECN001580','','Polyester',40.0,'Rubber',60.0,'Polyester','Rubber','Same code appears twice in the list – check which % is right'),
  ('70/70 coverd spandex 24F','','Nylon',78.0,'Spandex',22.0,'Nylon','Spandex',null)
) v(code, description, fiber, fiber_pct, elastane, elastane_pct, fiber_desc, elastane_desc, notes)
where not exists (select 1 from public.yarn_refs);

-- ---------- 10. Specification sheets ---------------------------------------
create table if not exists public.specifications (
  id          uuid primary key default gen_random_uuid(),
  ref_no      text not null,           -- e.g. EKD001261
  description text,
  buyer       text,
  status      text not null default 'Draft' check (status in ('Draft','Issued')),
  data        jsonb not null default '{}'::jsonb,   -- all sheet fields
  images      jsonb not null default '[]'::jsonb,   -- storage paths + captions
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) default auth.uid(),
  updated_at  timestamptz not null default now()
);
create index if not exists specifications_ref_idx on public.specifications(ref_no);

alter table public.yarn_refs      enable row level security;
alter table public.specifications enable row level security;
drop policy if exists "yarns read"  on public.yarn_refs;
drop policy if exists "yarns write" on public.yarn_refs;
create policy "yarns read"  on public.yarn_refs for select to authenticated using (public.is_staff());
create policy "yarns write" on public.yarn_refs for all to authenticated using (public.has_right('specs')) with check (public.has_right('specs'));
drop policy if exists "specs read"  on public.specifications;
drop policy if exists "specs write" on public.specifications;
create policy "specs read"  on public.specifications for select to authenticated using (public.is_staff());
create policy "specs write" on public.specifications for all to authenticated using (public.has_right('specs')) with check (public.has_right('specs'));

-- spec images go to the same photo store
drop policy if exists "specimens upload" on storage.objects;
create policy "specimens upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'specimens' and (public.has_right('enter') or public.has_right('specs')));

-- ---------- 11. Administrator: clear all test reports or all specifications ----------
create or replace function public.admin_clear(p_what text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer := 0;
begin
  if not public.has_role(array['admin','head']) then
    raise exception 'Only the Head of Laboratory or the Administrator can clear data';
  end if;
  if p_what = 'reports' then
    delete from public.samples where true;          -- results and history go with them
    get diagnostics n = row_count;
    delete from public.report_counters where true;  -- numbering starts again at 001
  elsif p_what = 'specs' then
    delete from public.specifications where true;
    get diagnostics n = row_count;
  else
    raise exception 'Unknown choice: %', p_what;
  end if;
  return n;
end $$;
revoke all on function public.admin_clear(text) from public, anon;
grant execute on function public.admin_clear(text) to authenticated;

-- ---------- 12. Delete a test request before it is submitted for approval ----------
create table if not exists public.deleted_requests (
  id             bigint generated always as identity primary key,
  sample_id      uuid,
  report_no      text,
  stage          text,
  reference_no   text,
  buyer_name     text,
  item_description text,
  status         text,
  reason         text not null,
  deleted_by     uuid references public.profiles(id) default auth.uid(),
  deleted_at     timestamptz not null default now()
);
alter table public.deleted_requests enable row level security;
drop policy if exists "deleted read" on public.deleted_requests;
create policy "deleted read" on public.deleted_requests for select to authenticated using (public.is_staff());

create or replace function public.delete_request(p_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.samples;
begin
  if not public.has_right('delete_req') then
    raise exception 'You do not have the right to delete test requests';
  end if;
  select * into s from public.samples where id = p_id;
  if not found then raise exception 'Test request not found'; end if;
  if s.status not in ('received','testing','returned') then
    raise exception 'Report % is already submitted or approved and cannot be deleted', s.report_no;
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Please give a reason'; end if;
  insert into public.deleted_requests (sample_id, report_no, stage, reference_no, buyer_name, item_description, status, reason)
  values (s.id, s.report_no, s.stage, s.reference_no, s.buyer_name, s.item_description, s.status, trim(p_reason));
  delete from public.samples where id = p_id;           -- results and history go with it
  return s.photos;                                      -- the app removes these photo files
end $$;
revoke all on function public.delete_request(uuid, text) from public, anon;
grant execute on function public.delete_request(uuid, text) to authenticated;

-- =====================================================================
--  AFTER you create your first user (Authentication > Users > Add user),
--  make yourself admin (change the e-mail) and run:
--
--  update public.profiles set role = 'admin'
--  where id = (select id from auth.users where email = 'you@naturubeg.com');
-- =====================================================================

-- =====================================================================
-- Lab settings shared by all users (version 16): e.g. test groups for the summary report
-- =====================================================================
create table if not exists public.lab_settings (
  key        text primary key,
  value      jsonb,
  updated_at timestamptz default now(),
  updated_by uuid default auth.uid()
);
alter table public.lab_settings enable row level security;
drop policy if exists "settings read" on public.lab_settings;
create policy "settings read" on public.lab_settings for select to authenticated using (public.is_staff());
drop policy if exists "settings write" on public.lab_settings;
create policy "settings write" on public.lab_settings for all to authenticated
  using (public.has_right('reports')) with check (public.has_right('reports'));
grant select, insert, update, delete on public.lab_settings to authenticated;

