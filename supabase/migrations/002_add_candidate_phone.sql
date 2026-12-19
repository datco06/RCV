alter table public.candidates
  add column if not exists phone text not null default '';
