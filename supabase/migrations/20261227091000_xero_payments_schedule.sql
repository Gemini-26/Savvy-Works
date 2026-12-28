-- ──────────────────────────────────────────────────────────────
-- Every 15 minutes, ask the `xero` edge function to sync payments. Does
-- nothing until an admin has picked a payment account.
--
-- Uses the vault secrets that scripts/setup-clock-out-push.mjs made for
-- send-push: same project, same CRON_SECRET, only the function name differs.
-- To stop it:  select cron.unschedule('xero-payments');
-- ──────────────────────────────────────────────────────────────

create or replace function xero_payments_tick() returns void
language plpgsql security definer set search_path = public as $$
declare v_url text; v_secret text;
begin
  if not exists (select 1 from xero_settings s join xero_oauth_tokens t on t.company_id = s.company_id
                 where s.payment_account_id is not null) then return; end if;
  select decrypted_secret into v_url    from vault.decrypted_secrets where name = 'send_push_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'send_push_secret';
  if v_url is null or v_secret is null then
    raise warning 'Xero payments not synced: send_push_url / send_push_secret are missing from the vault';
    return;
  end if;
  perform net.http_post(
    url     := regexp_replace(v_url, '/send-push/?$', '/xero'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body    := jsonb_build_object('action', 'sync_payments'),
    timeout_milliseconds := 120000
  );
end $$;
revoke all on function xero_payments_tick() from public, anon, authenticated;

select cron.schedule('xero-payments', '*/15 * * * *', $$select public.xero_payments_tick()$$);
