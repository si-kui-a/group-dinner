-- One row per (room, nickname). The room id is a random string in the page URL hash.
create table if not exists public.responses (
  room text not null check (char_length(room) between 6 and 40),
  nick text not null check (char_length(nick) between 1 and 20),
  data jsonb not null check (pg_column_size(data) < 20000),
  updated_at timestamptz not null default now(),
  primary key (room, nick)
);

alter table public.responses enable row level security;

-- Anyone holding the link may read and write; there is no login by design.
create policy "read" on public.responses for select to anon using (true);
create policy "insert" on public.responses for insert to anon with check (true);
create policy "update" on public.responses for update to anon using (true) with check (true);
create policy "delete" on public.responses for delete to anon using (true);
