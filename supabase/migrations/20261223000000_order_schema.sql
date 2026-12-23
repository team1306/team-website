-- Development replacement. No legacy purchases are imported. Keep existing
-- profiles, budget configuration, Auth identities and OAuth broker objects.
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
    cost numeric not null,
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
    cost numeric not null,
    quantity integer not null,
    "packAmount" integer not null default 1,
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
    exists (select from public.users where uuid = (select auth.uid())
            and role in ('president', 'programDirector', 'teamAdministrator'))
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
            exists (select from public.users as actor where actor.uuid = (select auth.uid())
                    and actor.role in ('president', 'programDirector', 'teamAdministrator'))
        );
    end if;

    if not exists (select from pg_policies where schemaname = 'public' and tablename = 'budget') then
        revoke all on public.budget from public, anon, authenticated;
        grant select,
            insert ("categoryID", "categoryName", "categoryPhase", "categoryBudget", enabled),
            update ("categoryID", "categoryName", "categoryPhase", "categoryBudget", enabled)
            on public.budget to authenticated;
        create policy budget_read on public.budget for select to authenticated using (true);
        create policy budget_manager_insert on public.budget for insert to authenticated with check (
            exists (select from public.users where uuid = (select auth.uid())
                    and role in ('president', 'programDirector', 'teamAdministrator', 'treasurer'))
        );
        create policy budget_manager_update on public.budget for update to authenticated using (
            exists (select from public.users where uuid = (select auth.uid())
                    and role in ('president', 'programDirector', 'teamAdministrator', 'treasurer'))
        );
    end if;
end;
$$;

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
