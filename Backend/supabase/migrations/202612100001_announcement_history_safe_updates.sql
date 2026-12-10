begin;

-- Hosted REST connections reject UPDATE without a WHERE clause. Tenant setup
-- invokes this helper from a trigger, so an unbounded count refresh also rejects
-- otherwise valid new accounts. Refresh only counts whose value changed.
create or replace function public.sync_announcement_history(p_tenant uuid default null)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(66341023);
  insert into public.notifications(tenant_id,title,message,kind,source_id,created_at,announcement_revision)
  select t.id,a.title,a.message,'announcement',a.id,a.created_at,a.revision
  from public.tenant_assignments t join public.profiles p on p.id=t.id
  cross join public.announcements a
  where t.status='active' and p.role='tenant' and (p_tenant is null or t.id=p_tenant)
  on conflict(tenant_id,source_id) where kind='announcement' do update
    set title=excluded.title,message=excluded.message,announcement_revision=excluded.announcement_revision,
      is_read=false,seen_at=null,acknowledged_at=null
    where public.notifications.announcement_revision<>excluded.announcement_revision
      or public.notifications.title<>excluded.title or public.notifications.message<>excluded.message;
  update public.announcements a set recipient_count=(
    select count(*) from public.notifications n where n.kind='announcement' and n.source_id=a.id
  ) where a.recipient_count is distinct from (
    select count(*) from public.notifications n where n.kind='announcement' and n.source_id=a.id
  );
end $$;
revoke all on function public.sync_announcement_history(uuid) from public,anon,authenticated;
notify pgrst, 'reload schema';
commit;
