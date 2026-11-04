-- 花商投資教室 2.0 資料庫
-- 原則：所有資料表對前端一律關閉（RLS 開啟且不給任何 policy），只透過 Edge Function（service role）存取。
-- 唯一例外是 sessions_public 檢視：學生端輪詢「現在第幾回合、倒數到幾點」，只含不敏感欄位。

create extension if not exists pgcrypto;

-- 劇本資料包（含未來價格與真名，絕不外流）
create table packs (
  code text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

-- 可登入控制台的老師（Supabase Auth 的 email）
create table teachers (
  email text primary key
);

create table classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique,            -- 學生登入用的班級代碼
  settings jsonb not null default '{}', -- timer、cryptoCap、trap、showYears
  created_at timestamptz not null default now()
);

create table students (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references classes(id) on delete cascade,
  seat int not null,
  nickname text not null default '',
  avatar jsonb,
  init_code text not null,              -- 老師發的初始碼；設定 PIN 後仍保留供重設
  pin_hash text,                        -- PBKDF2；null 表示尚未設定
  fails int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  unique (class_id, seat)
);

create table tokens (
  token text primary key,
  student_id uuid not null references students(id) on delete cascade,
  expires_at timestamptz not null
);
create index on tokens (student_id);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references classes(id) on delete cascade,
  code text not null references packs(code),
  status text not null default 'running' check (status in ('running', 'revealed', 'closed')),
  round int not null default 0 check (round between 0 and 8),
  deadline timestamptz,
  extra_at timestamptz,                 -- 老師推送號外的時間
  settings jsonb not null default '{}',
  ranking jsonb,                        -- 揭曉時寫入：全班＋NPC 排名
  created_at timestamptz not null default now(),
  revealed_at timestamptz
);
create index on sessions (class_id);

-- 每位學生在每個場次的完整狀態（引擎的 game 物件），只由 Edge Function 寫入
create table plays (
  session_id uuid not null references sessions(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  state jsonb not null,
  report jsonb,                         -- 最近一次收盤的回合報告
  reflection text not null default '',
  deep jsonb,                           -- 覆盤週反思寫作 {round, text}
  badges jsonb,                         -- 揭曉時寫入的系統徽章
  teacher_badges jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  primary key (session_id, student_id)
);

alter table packs enable row level security;
alter table teachers enable row level security;
alter table classes enable row level security;
alter table students enable row level security;
alter table tokens enable row level security;
alter table sessions enable row level security;
alter table plays enable row level security;

-- 專案設定為「新資料表不自動開放」，所以明確只給伺服器函式（service_role）權限；anon／authenticated 一律沒有
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
revoke all on all tables in schema public from anon, authenticated;

-- 學生端輪詢用：只有狀態、回合、倒數，沒有任何劇本內容
create view sessions_public as
  select id, class_id, status, round, deadline, extra_at from sessions;
grant select on sessions_public to anon, authenticated;
