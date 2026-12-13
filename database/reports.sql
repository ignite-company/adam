-- Reports contain database snapshots, never model output or external instructions.
insert into adam.agents(agent_key,display_name,responsibility,provider,enabled) values('internal_snapshot','Database summaries','Owner-requested SQL snapshots only','internal_sql',false);
create function adam_app.snapshot_report(request_id uuid, topic text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 ctx jsonb; data jsonb; heading text; task uuid; report uuid; key text; summary text;
begin
 if not adam_app.is_owner() then raise insufficient_privilege;end if;
 if request_id is null then raise invalid_parameter_value;end if;
 -- Runs the same owner, session and request limit checks as other operations.
 ctx:=adam_app.executive('context','{}');
 key:='owner-snapshot:'||auth.uid()||':'||request_id;
 case topic
 when 'cfo' then
   heading:='Finance';
   data:=jsonb_build_object('gross_cash_usd',ctx#>'{collection,recorded_gross_payments_usd}','goal_usd',ctx->'goal','last_payment',ctx#>'{collection,latest_payment_at}','projected_new_sales_usd',ctx#>'{forecast,projected_new_sales_usd}');
   summary:='Recorded gross payments: '||coalesce(data->>'gross_cash_usd','unknown')||' USD. Target: '||coalesce(data->>'goal_usd','unknown')||' USD. Projected sales are separate from cash.';
 when 'coo' then
   heading:='Delivery'; data:=ctx->'delivery';
   summary:='Tracker shows '||(data->>'open')||' open items, including '||(data->>'overdue')||' overdue. Confirm against actual delivery.';
 when 'cmo' then
   heading:='Acquisition'; data:=ctx->'ads';
   summary:='30-day ad import: '||coalesce(data->>'leads','unknown')||' leads, spend '||coalesce(data->>'spend','unknown')||' USD. Latest date: '||coalesce(data->>'latest_date','unavailable')||'.';
 when 'cro' then
   heading:='Sales'; data:=ctx->'outbound';
   summary:='30-day outbound tracker: '||coalesce(data->>'calls','unknown')||' calls and '||coalesce(data->>'bookings','unknown')||' bookings. Daily tracking may be incomplete.';
 when 'cto' then
   heading:='Technology'; data:=jsonb_build_object('external_roles_enabled',(select count(*) from adam.agents where provider<>'internal_sql' and enabled),'available_roles',(select count(*) from adam.agents where provider<>'internal_sql'));
   summary:='External workflow registry: '||(data->>'external_roles_enabled')||' enabled out of '||(data->>'available_roles')||'. This checks configuration only.';
 when 'research' then
   heading:='Research'; data:=jsonb_build_object('reviewed',(select count(*) from adam.knowledge where evidence_status='reviewed'),'drafts',(select count(*) from adam.knowledge where evidence_status='draft'));
   summary:='Knowledge library: '||(data->>'reviewed')||' reviewed items and '||(data->>'drafts')||' drafts.';
 else raise invalid_parameter_value;
 end case;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 select id into report from adam.reports where report_key=key;
 if report is null then
   if (select count(*) from adam.reports where report_key like 'owner-snapshot:%' and created_at>now()-interval '1 hour')>=12 then raise exception 'Report limit' using errcode='PT429'; end if;
   insert into adam.tasks(task_key,title,instructions,status)
     values(key,heading||' snapshot','Internal database summary only','completed') returning id into task;
   insert into adam.reports(agent_key,report_key,task_id,findings,evidence)
     values('internal_snapshot',key,task,summary,jsonb_build_array(jsonb_build_object('source','database','as_of',ctx->'as_of','topic',topic,'values',data))) returning id into report;
   insert into adam.audit_log(event_type,object_ref,detail) values('executive.report',report::text,jsonb_build_object('actor',auth.uid(),'topic',topic));
 end if;
 select findings into strict summary from adam.reports where id=report and report_key=key and evidence#>>'{0,topic}'=topic;
 return jsonb_build_object('id',report,'verified',true,'summary',summary);
end $$;
revoke all on function adam_app.snapshot_report(uuid,text) from public,anon;
grant execute on function adam_app.snapshot_report(uuid,text) to authenticated;
create function public.adam_snapshot_report(request_id uuid,topic text) returns jsonb language sql security invoker set search_path='' as $$
 select adam_app.snapshot_report(request_id,topic)
$$;
revoke all on function public.adam_snapshot_report(uuid,text) from public,anon;
grant execute on function public.adam_snapshot_report(uuid,text) to authenticated;
