-- Development replacement. No legacy purchases are imported. Keep existing
-- profiles, budget configuration, Auth identities and OAuth broker objects.
-- Run this entire file once in the DEVELOPMENT SQL Editor. This removes
-- public.purchases and resets categorySpent. Any error rolls back all steps.
begin;

drop function if exists public.change_purchase_approval(text, text, boolean);
drop function if exists public.edit_purchase_if_unchanged(text, jsonb, jsonb);
drop function if exists public.recalculate_category_spent(text);
drop table if exists public.purchases;

create table if not exists public.users (
    uuid uuid primary key references auth.users(id),
    name text not null,
    role text not null default 'student',
    "pictureLink" text,
    "slackUserId" text
);

do $$
begin
    if exists (select from information_schema.columns
               where table_schema = 'public' and table_name = 'users' and column_name = 'user_id') then
        alter table public.users rename column user_id to uuid;
        alter table public.users rename column picture to "pictureLink";
        alter table public.users rename column slack_userid to "slackUserId";
    end if;
end;
$$;

-- Column renames update policy expressions, but not SQL function bodies.
create or replace function public.current_user_role() returns text
language sql stable security definer set search_path = '' as $$
    select role from public.users where uuid = auth.uid();
$$;

create table if not exists public.budget (
    "categoryID" text primary key,
    "categoryName" text not null,
    "categoryPhase" text not null,
    "categoryBudget" numeric not null,
    "categorySpent" numeric not null default 0,
    enabled boolean not null default true
);

-- The new order ledger starts empty, even if a previous ledger had spending.
alter table public.budget alter column "categorySpent" set default 0;
update public.budget set "categorySpent" = 0 where "categorySpent" is distinct from 0;

create table public.orders (
    "purchaseID" text primary key,
    cost numeric not null check (cost >= 0),
    requestor uuid not null references public.users(uuid),
    category text not null references public.budget("categoryID") on update cascade,
    status text not null default 'needsApproval' check (status in
        ('needsApproval', 'approved', 'purchased', 'selfPurchased', 'received', 'rejected', 'onHold')),
    vendor text not null,
    reason text,
    "requestName" text not null,
    expedited text check (expedited in ('requested', 'approved', 'rejected')),
    "slackThreadID" text,
    "vendorOrderNumber" text,
    "createdAt" timestamptz not null default now(),
    "orderedAt" timestamptz
);

create index orders_category_idx on public.orders(category);
create index orders_requestor_idx on public.orders(requestor);

create table public.items (
    "itemID" uuid primary key default gen_random_uuid(),
    name text not null,
    cost numeric not null check (cost >= 0),
    quantity integer not null check (quantity > 0),
    "packAmount" integer not null default 1 check ("packAmount" > 0),
    link text not null,
    comments text,
    status text not null default 'inProgress' check (status in ('inProgress', 'onHold', 'received')),
    "orderID" text not null references public.orders("purchaseID") on delete cascade
);

create index items_order_idx on public.items("orderID");

create table public.approvals (
    "approvalID" uuid primary key default gen_random_uuid(),
    "requiredRole" text not null,
    "orderID" text not null references public.orders("purchaseID") on delete cascade,
    approver uuid references public.users(uuid),
    "approvedAt" timestamptz,
    check ((approver is null) = ("approvedAt" is null)),
    unique ("orderID", "requiredRole")
);

create index approvals_approver_idx on public.approvals(approver);

create function public.stamp_order_purchase() returns trigger
language plpgsql set search_path = '' as $$
begin
    new."orderedAt" := now();
    return new;
end;
$$;

create trigger stamp_order_purchase before insert or update of status on public.orders
for each row when (new.status in ('purchased', 'selfPurchased') and new."orderedAt" is null)
execute function public.stamp_order_purchase();

create function public.sync_order_item_status() returns trigger
language plpgsql set search_path = '' as $$
begin
    update public.items
    set status = case new.status
        when 'onHold' then 'onHold'
        when 'received' then 'received'
        else 'inProgress'
    end
    where "orderID" = new."purchaseID";
    return null;
end;
$$;

create trigger sync_order_item_status after update of status on public.orders
for each row when (old.status is distinct from new.status)
execute function public.sync_order_item_status();

-- Authenticated order deletion also needs to refresh spending. Lock both
-- affected budgets in a consistent order before reading totals so concurrent
-- commits are visible to the following statement under READ COMMITTED.
create function public.refresh_order_spending() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    categories text[] := array[old.category, new.category];
begin
    perform 1 from public.budget where "categoryID" = any(categories)
        order by "categoryID" for no key update;

    update public.budget b
    set "categorySpent" = (
        select coalesce(sum(round(o.cost, 2)), 0)
        from public.orders o
        where o.category = b."categoryID"
          and o.status in ('purchased', 'selfPurchased', 'received')
    )
    where b."categoryID" = any(categories);
    return null;
end;
$$;

create trigger refresh_order_spending
after insert or delete or update of status, category, cost on public.orders
for each row execute function public.refresh_order_spending();

revoke execute on function public.stamp_order_purchase(), public.sync_order_item_status(),
    public.refresh_order_spending() from public, anon, authenticated;

alter table public.users enable row level security;
alter table public.budget enable row level security;
alter table public.orders enable row level security;
alter table public.items enable row level security;
alter table public.approvals enable row level security;

grant all on public.users, public.budget, public.orders, public.items, public.approvals to service_role;
revoke all on public.orders, public.items, public.approvals from public, anon, authenticated;
grant select on public.orders, public.items, public.approvals to authenticated;
grant delete on public.orders to authenticated;

create policy orders_read on public.orders for select to authenticated using (true);
create policy items_read on public.items for select to authenticated using (true);
create policy approvals_read on public.approvals for select to authenticated using (true);
create policy orders_admin_delete on public.orders for delete to authenticated using (
    (select public.current_user_role()) in ('president', 'programDirector', 'teamAdministrator')
);

-- Keep existing policies intact. On a fresh installation an authenticated
-- user may create only their own student profile. Limit writable columns
-- so even managers cannot set derived spending or reassign profile IDs.
do $$
begin
    if not exists (select from pg_policies where schemaname = 'public' and tablename = 'users') then
        revoke all on public.users from public, anon, authenticated;
        grant select, insert, update (name, role) on public.users to authenticated;
        create policy users_read on public.users for select to authenticated using (true);
        create policy users_signup on public.users for insert to authenticated
            with check (uuid = (select auth.uid()) and role = 'student');
        create policy users_admin_update on public.users for update to authenticated using (
            (select public.current_user_role()) in ('president', 'programDirector', 'teamAdministrator')
        );
    end if;

    if not exists (select from pg_policies where schemaname = 'public' and tablename = 'budget') then
        revoke all on public.budget from public, anon, authenticated;
        grant select on public.budget to authenticated;
        create policy budget_read on public.budget for select to authenticated using (true);
        create policy budget_manager_insert on public.budget for insert to authenticated with check (
            (select public.current_user_role()) in ('president', 'programDirector', 'teamAdministrator', 'treasurer')
        );
        create policy budget_manager_update on public.budget for update to authenticated using (
            (select public.current_user_role()) in ('president', 'programDirector', 'teamAdministrator', 'treasurer')
        );
    end if;
end;
$$;

-- Existing manager policies still apply. Only the trigger writes spending.
revoke insert, update on public.budget from public, anon, authenticated;
grant insert ("categoryID", "categoryName", "categoryPhase", "categoryBudget", enabled),
      update ("categoryID", "categoryName", "categoryPhase", "categoryBudget", enabled)
      on public.budget to authenticated;

-- Preserve the existing API and export shapes without duplicating stored data.
-- Run all underlying reads with the caller's permissions.
create view public.order_records with (security_invoker = true) as
select o."purchaseID", o."requestName", o.requestor, o.cost, o.vendor, o.reason,
       o."createdAt", o."orderedAt", o."vendorOrderNumber", o.xmin::text as revision,
       o.category as catagory, o."slackThreadID" as "slack-thread-id",
       coalesce(o.expedited, 'NULL') as expidited,
       case o.status when 'needsApproval' then 'needsAproval'
                     when 'received' then 'recived' else o.status end as status,
       coalesce((
           select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'id', i."itemID", 'ItemName', i.name, 'ItemCost', i.cost,
               'ItemQuantity', i.quantity, 'ItemLink', i.link, 'comments', i.comments
           )) order by i."itemID")
           from public.items i where i."orderID" = o."purchaseID"
       ), '[]'::jsonb) as items,
       coalesce((
           select jsonb_agg(jsonb_build_object(
               'requiredRole', a."requiredRole", 'approved', a.approver is not null,
               'approver', coalesce(a.approver::text, '')
           ) order by case a."requiredRole" when 'studentLead' then 1
                         when 'mentor' then 2 when 'mentorLead' then 2
                         when 'president' then 3 else 4 end)
           from public.approvals a where a."orderID" = o."purchaseID"
       ), '[]'::jsonb) as approvers
from public.orders o;

revoke all on public.order_records from public, anon, authenticated;
grant select on public.order_records to authenticated, service_role;

-- Only server routes may supply approval decisions and totals. Every mutation
-- updates the parent row, so xmin detects stale reads even for child-only edits.
create function public.save_order(p_id text, p_revision text, p_changes jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
    next_status text := case p_changes->>'status'
        when 'needsAproval' then 'needsApproval'
        when 'recived' then 'received'
        else p_changes->>'status' end;
    changed_items integer;
begin
    if p_revision is null then
        if not (p_changes ?& array['items','approvers']) then
            raise exception 'New orders require items and approvals';
        end if;
        insert into public.orders ("purchaseID", "requestName", requestor, category,
                                   cost, vendor, reason, status)
        values (p_id, p_changes->>'requestName', (p_changes->>'requestor')::uuid,
                p_changes->>'catagory', (p_changes->>'cost')::numeric,
                p_changes->>'vendor', p_changes->>'reason', next_status)
        on conflict ("purchaseID") do nothing;
    else
        update public.orders set
            "requestName" = coalesce(p_changes->>'requestName', "requestName"),
            requestor = coalesce((p_changes->>'requestor')::uuid, requestor),
            category = coalesce(p_changes->>'catagory', category),
            cost = coalesce((p_changes->>'cost')::numeric, cost),
            vendor = coalesce(p_changes->>'vendor', vendor),
            reason = coalesce(p_changes->>'reason', reason),
            "vendorOrderNumber" = coalesce(p_changes->>'vendorOrderNumber', "vendorOrderNumber"),
            expedited = case when p_changes ? 'expidited'
                then nullif(p_changes->>'expidited', 'NULL') else expedited end,
            status = coalesce(next_status, status)
        where "purchaseID" = p_id and xmin::text = p_revision;
    end if;
    if not found then return null; end if;

    if p_changes ? 'items' then
        delete from public.items i where i."orderID" = p_id and not exists (
            select from jsonb_array_elements(p_changes->'items') x
            where (x->>'id')::uuid = i."itemID"
        );
        insert into public.items as i ("orderID", "itemID", name, cost, quantity, link, comments)
        select p_id, id, "ItemName", "ItemCost", "ItemQuantity", "ItemLink", comments
        from jsonb_to_recordset(p_changes->'items') as x(
            id uuid, "ItemName" text, "ItemCost" numeric, "ItemQuantity" integer,
            "ItemLink" text, comments text
        )
        on conflict ("itemID") do update set
            name = excluded.name, cost = excluded.cost, quantity = excluded.quantity,
            link = excluded.link, comments = excluded.comments
        where i."orderID" = p_id;
        get diagnostics changed_items = row_count;
        if changed_items = 0 or changed_items <> jsonb_array_length(p_changes->'items') then
            raise exception 'Missing items or item belongs to a different order';
        end if;
    end if;

    if p_changes ? 'approvers' then
        delete from public.approvals a where a."orderID" = p_id and not exists (
            select from jsonb_array_elements(p_changes->'approvers') x
            where x->>'requiredRole' = a."requiredRole"
        );
        insert into public.approvals as a ("orderID", "requiredRole", approver, "approvedAt")
        select p_id, "requiredRole", case when approved then approver::uuid end,
               case when approved then now() end
        from jsonb_to_recordset(p_changes->'approvers') as x(
            "requiredRole" text, approved boolean, approver text
        )
        on conflict ("orderID", "requiredRole") do update set
            approver = excluded.approver, "approvedAt" = excluded."approvedAt"
        where a.approver is distinct from excluded.approver;
        if jsonb_array_length(p_changes->'approvers') = 0 then
            raise exception 'Missing approvals';
        end if;
    end if;

    return (select to_jsonb(r) from public.order_records r where r."purchaseID" = p_id);
end;
$$;

revoke all on function public.save_order(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_order(text, text, jsonb) to service_role;
notify pgrst, 'reload schema';
commit;

-- Return only migration checks, without exposing profiles or order data.
select to_regclass('public.purchases') is null as old_table_removed,
       (select count(*) from public.order_records) as orders,
       (select count(*) from public.budget where "categorySpent" <> 0) as nonzero_budgets,
       has_function_privilege('service_role','public.save_order(text,text,jsonb)','execute') as server_can_save,
       has_function_privilege('authenticated','public.save_order(text,text,jsonb)','execute') as client_can_save;
