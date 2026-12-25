-- Hera Hospitality reservation system — PostgreSQL schema (Supabase compatible).
--
-- The API applies this file automatically on every start; every statement is
-- idempotent, so it never drops or overwrites data. You can also paste it into
-- the Supabase SQL editor.
--
-- Row Level Security is enabled on every table with NO policies. That blocks
-- Supabase's public Data API (anon / authenticated keys) from reading guest
-- data; the API server connects as the table owner, which bypasses RLS.

create extension if not exists btree_gist;

-- Staff accounts ----------------------------------------------------------
create table if not exists users (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null check (length(name) between 1 and 100),
  username              text not null check (length(username) between 1 and 50),
  password_hash         text not null,
  role                  text not null check (role in ('Administrator', 'Receptionist')),
  status                text not null default 'Active' check (status in ('Active', 'Inactive')),
  must_change_password  boolean not null default true,
  token_version         integer not null default 0,  -- bumped to sign out existing sessions
  last_login            timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create unique index if not exists users_username_key on users (lower(username));

-- Accommodation units -----------------------------------------------------
create table if not exists rooms (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 60),
  category    text not null check (category in ('Deluxe Room', 'Executive Room', 'Business Suite', 'Presidential Suite')),
  active      boolean not null default true,
  sort_order  integer not null default 100,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists rooms_name_key on rooms (lower(name));

-- Guests ------------------------------------------------------------------
create table if not exists guests (
  id                uuid primary key default gen_random_uuid(),
  full_name         text not null check (length(full_name) between 1 and 120),
  phone             text not null,
  phone_normalized  text not null,  -- digits only (plus leading +), used to link repeat guests
  email             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists guests_phone_idx on guests (phone_normalized);
create index if not exists guests_name_idx on guests (lower(full_name));

-- Reservations ------------------------------------------------------------
create table if not exists reservations (
  id                   uuid primary key default gen_random_uuid(),
  reference            text not null unique,
  guest_id             uuid not null references guests (id),
  room_id              uuid not null references rooms (id),
  check_in             date not null,
  check_out            date not null,
  number_of_guests     integer check (number_of_guests between 1 and 20),
  notes                text not null default '',
  status               text not null default 'Reserved' check (status in ('Reserved', 'Checked In', 'Checked Out', 'Cancelled')),
  cancellation_reason  text,
  created_by           uuid not null references users (id),
  updated_by           uuid not null references users (id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint reservations_dates_check check (check_out > check_in),
  -- The database itself refuses two active stays in the same room on the same
  -- night. Check-in is inclusive, check-out exclusive ('[)'), so a guest can
  -- arrive on the day the previous guest leaves.
  constraint reservations_no_overlap exclude using gist (
    room_id with =,
    daterange(check_in, check_out, '[)') with &&
  ) where (status in ('Reserved', 'Checked In'))
);
create index if not exists reservations_guest_idx on reservations (guest_id);
create index if not exists reservations_dates_idx on reservations (check_in, check_out);
create index if not exists reservations_created_idx on reservations (created_at desc);

-- Who changed a reservation's status, and when.
create table if not exists reservation_status_history (
  id              bigint generated always as identity primary key,
  reservation_id  uuid not null references reservations (id) on delete cascade,
  status          text not null,
  changed_by      uuid not null references users (id),
  changed_at      timestamptz not null default now(),
  note            text
);
create index if not exists status_history_res_idx on reservation_status_history (reservation_id, changed_at);

-- Activity log --------------------------------------------------------------
create table if not exists audit_logs (
  id           bigint generated always as identity primary key,
  user_id      uuid references users (id),
  username     text,
  role         text,
  action       text not null,
  entity_type  text,
  entity_id    uuid,
  reference    text,
  summary      text not null,
  changes      jsonb,
  ip           text,
  created_at   timestamptz not null default now()
);
create index if not exists audit_logs_created_idx on audit_logs (created_at desc);
create index if not exists audit_logs_action_idx on audit_logs (action);

-- System settings (single row) --------------------------------------------
create table if not exists settings (
  key                      text primary key default 'global' check (key = 'global'),
  hotel_name               text not null default 'Hera Hospitality',
  timezone                 text not null default 'Africa/Lagos',
  check_in_time            text not null default '14:00',
  check_out_time           text not null default '12:00',
  allow_same_day_turnover  boolean not null default true,
  updated_at               timestamptz not null default now()
);
insert into settings (key) values ('global') on conflict (key) do nothing;

-- Keep the Supabase Data API away from hotel data.
alter table users enable row level security;
alter table rooms enable row level security;
alter table guests enable row level security;
alter table reservations enable row level security;
alter table reservation_status_history enable row level security;
alter table audit_logs enable row level security;
alter table settings enable row level security;
