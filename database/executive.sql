-- Additive. The existing read-only context API and all source tables stay intact.
create table adam_app.exchanges (
 owner_id uuid not null references auth.users(id), id uuid primary key,
 question text not null, answer text not null, topic text not null,
 created_at timestamptz not null default now()
);
create index exchanges_recent on adam_app.exchanges(owner_id,created_at desc);
create table adam_app.notes (
 owner_id uuid not null references auth.users(id), id uuid primary key,
 kind text not null check(kind in ('preference','event','decision','lesson','goal','commitment','recommendation','outcome','client','observation','assumption')),
 body text not null, updated_at timestamptz not null default now()
);
create unique index notes_unique on adam_app.notes(owner_id,lower(btrim(body)));
create table adam_app.work (
 owner_id uuid not null references auth.users(id), request_id uuid primary key,
 task_id uuid not null unique references adam.tasks(id), approval_id uuid not null unique references adam.approvals(id),
 lane text not null check(lane in ('coo','cfo','cmo','cro','cto','research')),
 created_at timestamptz not null default now()
);
create table adam_app.throttle(owner_id uuid primary key, bucket timestamptz not null, hits int not null);
alter table adam_app.exchanges enable row level security;
alter table adam_app.notes enable row level security;
alter table adam_app.work enable row level security;
alter table adam_app.throttle enable row level security;
revoke all on adam_app.exchanges,adam_app.notes,adam_app.work,adam_app.throttle from public,anon,authenticated;

create function adam_app.executive(op text, args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid := auth.uid(); d date:=(now() at time zone 'America/New_York')::date;
 k uuid; t uuid; a uuid; txt text:=btrim(args->>'text'); n int; result jsonb;
 bucket_time timestamptz:=date_trunc('minute',now()); state text;
begin
 if not adam_app.is_owner() or u is null then raise insufficient_privilege; end if;
 if jsonb_typeof(args) is distinct from 'object' or octet_length(args::text)>20000 then raise invalid_parameter_value; end if;
 insert into adam_app.throttle as r values(u,bucket_time,1)
 on conflict(owner_id) do update set hits=case when r.bucket=excluded.bucket then r.hits+1 else 1 end,bucket=excluded.bucket returning hits into n;
 if n>90 then raise exception 'Slow down' using errcode='PT429'; end if;
 if op='ping' then return jsonb_build_object('ok',true); end if;
 if op='context' then
   result:=adam_app.context(left(coalesce(args->>'query',''),400));
   return result || jsonb_build_object(
    'today',d,
    'goal',(select cash_target_usd from adam.goals where month_start=date_trunc('month',d)::date),
    'scenario',(select jsonb_build_object('double_spend',round(2*expected_ad_spend_usd,2),
       'double_ad_sales',round(2*projected_ad_sales_usd,2),'double_total',round(projected_new_sales_usd+projected_ad_sales_usd,2)) from adam.forecast where month_start=date_trunc('month',d)::date),
    'prospects',(select coalesce(jsonb_agg(p),'[]') from (
       select left(company_name,100) company,stage,left(next_action,240) next_action,next_action_due,last_contact_at,updated_at
       from public.hq_opportunities where stage in ('hot','lead') order by (next_action_due<=now()) desc nulls last,(stage='hot') desc,next_action_due asc nulls last,updated_at desc limit 8)p),
    'risks',(select coalesce(jsonb_agg(p),'[]') from (
       select left(client_name,100) client,left(deliverable,220) deliverable,due_date,status,updated_at
       from public.deliverables_tracker where status in ('not_started','in_progress','blocked') and (due_date<=d+3 or status='blocked')
       order by due_date asc nulls last limit 6)p),
    'trend',(select jsonb_build_object('week',round(sum(recorded_spend_usd) filter(where spend_date>=d-6)/nullif(sum(recorded_leads) filter(where spend_date>=d-6),0),2),
        'prior',round(sum(recorded_spend_usd) filter(where spend_date<d-6)/nullif(sum(recorded_leads) filter(where spend_date<d-6),0),2),
        'days',count(distinct spend_date)) from adam.ad_daily where spend_date between d-13 and d),
    'recent',(select coalesce(jsonb_agg(p),'[]') from (select distinct on (category) category,title,left(content,600) content,evidence_status,occurred_at
       from adam.memory where category in ('sales','risk','lesson','offer','decision','loss','marketing','operations') order by category,occurred_at desc)p),
    'decisions',(select coalesce(jsonb_agg(p),'[]') from (select left(decision,250) decision,left(rationale,250) rationale,left(outcome,250) outcome,review_at,decided_at from adam.decisions order by decided_at desc limit 5)p),
    'notes',(select coalesce(jsonb_agg(p),'[]') from (select kind,body,updated_at from adam_app.notes where owner_id=u order by
       ts_rank(to_tsvector('english',body),websearch_to_tsquery('english',left(coalesce(args->>'query',''),400))) desc,updated_at desc limit 10)p),
    'reports',(select coalesce(jsonb_agg(p),'[]') from (select agent_key,left(findings,500) findings,review_status,created_at from adam.reports where review_status<>'rejected' order by created_at desc limit 4)p),
    'due',(select count(*) from adam_app.work w join adam.tasks s on s.id=w.task_id where w.owner_id=u and s.status='ready' and s.due_at<=now())
   );
 end if;
 if op='sync' then
   return jsonb_build_object(
    'history',(select coalesce(jsonb_agg(p order by p.created_at),'[]') from (select id,question,answer,topic,created_at from adam_app.exchanges where owner_id=u and created_at>now()-interval '30 days' order by created_at desc limit 25)p),
    'notes',(select coalesce(jsonb_agg(p),'[]') from (select id,kind,body,updated_at from adam_app.notes where owner_id=u order by updated_at desc limit 200)p),
    'work',(select coalesce(jsonb_agg(p),'[]') from (select w.request_id id,w.lane,s.title,s.instructions,s.status,s.due_at,b.status approval,w.created_at
      from adam_app.work w join adam.tasks s on w.task_id=s.id join adam.approvals b on b.id=w.approval_id
      where w.owner_id=u order by (s.status in ('draft','ready')) desc,w.created_at desc limit 100)p));
 end if;
 k:=(args->>'id')::uuid;
 if k is null then raise invalid_parameter_value; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 case op
 when 'exchange' then
   if length(coalesce(txt,'')) not between 1 and 2000 or length(coalesce(args->>'answer','')) not between 1 and 5000 then raise invalid_parameter_value; end if;
   insert into adam_app.exchanges values(u,k,txt,args->>'answer',left(coalesce(args->>'topic',''),40),now()) on conflict(id) do nothing;
   delete from adam_app.exchanges where owner_id=u and (created_at<now()-interval '30 days' or id in
     (select id from adam_app.exchanges where owner_id=u order by created_at desc offset 25));
   if not exists(select 1 from adam_app.exchanges where owner_id=u and id=k and question=txt and answer=args->>'answer') then raise invalid_parameter_value; end if;
 when 'forget_exchange' then
   delete from adam_app.exchanges where owner_id=u and id=k;
   if not found then raise no_data_found; end if;
 when 'note' then
   if length(coalesce(txt,'')) not between 2 and 1000 then raise invalid_parameter_value; end if;
   if args ? 'version' then
      update adam_app.notes set body=txt,kind=args->>'kind',updated_at=clock_timestamp() where id=k and owner_id=u and updated_at=(args->>'version')::timestamptz;
      if not found then raise exception 'Stale edit' using errcode='PT409'; end if;
   else
      select id into t from adam_app.notes where owner_id=u and lower(btrim(body))=lower(txt);
      if found then return jsonb_build_object('id',t,'verified',true,'duplicate',true); end if;
      if (select count(*) from adam_app.notes where owner_id=u)>=200 then raise invalid_parameter_value; end if;
      insert into adam_app.notes values(u,k,args->>'kind',txt,now());
   end if;
   if not exists(select from adam_app.notes where owner_id=u and id=k and body=txt) then raise no_data_found; end if;
 when 'forget_note' then
   delete from adam_app.notes where owner_id=u and id=k and updated_at=(args->>'version')::timestamptz;
   if not found then raise no_data_found; end if;
 when 'propose' then
   if length(coalesce(txt,'')) not between 2 and 240 or length(coalesce(args->>'plan','')) not between 2 and 2000 then raise invalid_parameter_value; end if;
   if (select count(*) from adam_app.work w join adam.tasks s on s.id=w.task_id where owner_id=u and s.status in ('draft','ready'))>=80 then raise invalid_parameter_value; end if;
   insert into adam.tasks(task_key,title,instructions,status,due_at) values('private:'||k,txt,args->>'plan','draft',(args->>'due')::timestamptz) returning id into t;
   insert into adam.approvals(task_id,action_summary) values(t,'Activate internal task only: '||txt) returning id into a;
   insert into adam_app.work values(u,k,t,a,args->>'lane',now());
 when 'approve','reject','finish' then
   select w.task_id,w.approval_id into strict t,a from adam_app.work w where w.request_id=k and w.owner_id=u for update;
   if op='finish' then
     if not exists(select from adam.approvals where id=a and task_id=t and status='approved') then raise insufficient_privilege; end if;
     update adam.tasks set status='completed',updated_at=now() where id=t and status='ready';
     if not found then raise invalid_parameter_value; end if;
   else
     update adam.approvals set status=case when op='approve' then 'approved' else 'rejected' end,decided_at=now() where id=a and task_id=t and status='pending';
     if not found then raise invalid_parameter_value; end if;
     update adam.tasks set status=case when op='approve' then 'ready' else 'canceled' end,updated_at=now() where id=t and status='draft';
     if not found then raise invalid_parameter_value; end if;
   end if;
 else raise invalid_parameter_value;
 end case;
 if op in ('propose','approve','reject','finish') then
   select s.status into strict state from adam.tasks s join adam.approvals b on b.task_id=s.id where s.id=t and b.id=a and
     (s.status,b.status) in (('draft','pending'),('ready','approved'),('completed','approved'),('canceled','rejected'));
 end if;
 insert into adam.audit_log(event_type,object_ref,detail) values('executive.'||op,k::text,jsonb_build_object('actor',u,'status',state));
 return jsonb_build_object('id',k,'verified',true,'state',state);
end $$;
revoke all on function adam_app.executive(text,jsonb) from public,anon;
grant execute on function adam_app.executive(text,jsonb) to authenticated;
create function public.adam_executive(op text,args jsonb) returns jsonb
 language sql security invoker set search_path='' as $$ select adam_app.executive(op,args) $$;
revoke all on function public.adam_executive(text,jsonb) from public,anon;
grant execute on function public.adam_executive(text,jsonb) to authenticated;
