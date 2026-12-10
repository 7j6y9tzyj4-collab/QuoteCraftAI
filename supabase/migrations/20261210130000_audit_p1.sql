-- Audit 2026-12-10, P1: shared link expiry/revocation, Stripe idempotency + atomic payments. Additive only.

-- (8) shared links: revoke + expiry (existing links keep working: expires_at stays NULL for them)
alter table shared_quotes add column if not exists revoked_at timestamptz;
alter table shared_quotes add column if not exists expires_at timestamptz;
create or replace function shared_quote_default_expiry() returns trigger language plpgsql as $$
begin if new.expires_at is null then new.expires_at := now() + interval '365 days'; end if; return new; end $$;
drop trigger if exists trg_shared_quote_expiry on shared_quotes;
create trigger trg_shared_quote_expiry before insert on shared_quotes for each row execute function shared_quote_default_expiry();

-- (11) Stripe: every webhook event processed once; all project payments of a checkout written in one transaction
create table if not exists stripe_events (id text primary key, type text, created_at timestamptz not null default now());
alter table stripe_events enable row level security;

create or replace function record_stripe_payment(p_user uuid, p_session text, p_allocs jsonb, p_method text, p_date text) returns int
language plpgsql security definer set search_path to 'public' as $$
declare a jsonb; i int := 0; n int := 0; pid text; pay jsonb;
begin
  for a in select * from jsonb_array_elements(p_allocs) loop
    pid := 'stripe_' || p_session || '_' || i;
    pay := jsonb_build_object('id', pid, 'date', p_date, 'amount', (a->>'amount')::numeric, 'method', p_method);
    insert into stripe_payments(id, user_id, sid, payment, session) values (pid, p_user, a->>'sid', pay, p_session) on conflict (id) do nothing;
    if found then
      perform add_statement_payment(p_user, a->>'sid', pay);
      n := n + 1;
    end if;
    i := i + 1;
  end loop;
  return n;
end $$;
revoke all on function record_stripe_payment(uuid, text, jsonb, text, text) from public, anon, authenticated;
