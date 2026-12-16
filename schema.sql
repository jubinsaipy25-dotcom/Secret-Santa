create table if not exists public.events (
  id text primary key,
  title text not null,
  event_date date not null,
  admin_token text not null,
  invite_token text not null,
  status text not null default 'open' check (status in ('open','closed','drawn')),
  created_at timestamptz not null default now()
);
create table if not exists public.participants (
  id text primary key,
  event_id text not null references public.events(id) on delete cascade,
  name text not null,
  reveal_token text not null unique,
  recipient_id text references public.participants(id),
  created_at timestamptz not null default now(),
  unique(event_id, name)
);
alter table public.events enable row level security;
alter table public.participants enable row level security;
-- No public policies: only the server's service-role key accesses these tables.
