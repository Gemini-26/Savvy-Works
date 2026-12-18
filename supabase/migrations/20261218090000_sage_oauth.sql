-- ──────────────────────────────────────────────────────────────
-- SAGE ACCOUNTING — OAuth 2.0 (Sage Account / Sage ID) login
--
-- Sage is moving its Accounting API from Basic Auth (API key + username +
-- password) to OAuth 2.0 with multi-factor login. Once Sage issues our client
-- ID and secret (function secrets SAGE_CLIENT_ID / SAGE_CLIENT_SECRET), an
-- admin presses "Connect Sage" once, signs in on Sage's own page with MFA,
-- and Sage sends them back to the `sage-oauth-callback` edge function.
--
--   sage_oauth_states  the short-lived "state" (and PKCE code verifier) for one
--                      Connect click, so the callback knows which company and
--                      admin started it and can reject forged callbacks.
--   sage_oauth_tokens  one row per company: the current access token and the
--                      rotating refresh token Sage hands back.
--
-- Tokens are as good as a password: RLS is on with NO policies, so only the
-- edge functions (service role) can read or write either table. The app only
-- ever sees "connected by X at Y" through the `sage` function's status call.
-- ──────────────────────────────────────────────────────────────

create table if not exists sage_oauth_states (
  state          text primary key,
  company_id     uuid not null references companies(id) on delete cascade,
  profile_id     uuid references profiles(id) on delete set null,
  code_verifier  text,
  created_at     timestamptz not null default now()
);

create table if not exists sage_oauth_tokens (
  company_id         uuid primary key references companies(id) on delete cascade,
  access_token       text not null,
  refresh_token      text,
  expires_at         timestamptz,
  scope              text,
  connected_by       uuid references profiles(id) on delete set null,
  connected_by_name  text,
  connected_at       timestamptz not null default now(),
  refreshed_at       timestamptz
);

alter table sage_oauth_states enable row level security;
alter table sage_oauth_tokens enable row level security;

revoke all on sage_oauth_states from anon, authenticated;
revoke all on sage_oauth_tokens from anon, authenticated;
grant all on sage_oauth_states, sage_oauth_tokens to service_role;
