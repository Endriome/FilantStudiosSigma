const { Pool } = require('pg');
const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is not set. See README.md.'); process.exit(1); }
const local = /localhost|127\.0\.0\.1/.test(url);
const pool = new Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 10 });

const init = () => pool.query(`
create table if not exists users(
  id serial primary key,
  username text unique not null,
  display_name text not null,
  bio text not null default '',
  password_hash text not null,
  role text not null default 'user',      -- user | staff | head
  staff_title text,
  avatar bytea, avatar_type text,
  created_at timestamptz not null default now());
create table if not exists sessions(
  token text primary key,
  user_id int not null references users(id) on delete cascade,
  created_at timestamptz not null default now());
create table if not exists projects(
  id serial primary key,
  slug text unique not null,
  owner_id int not null references users(id) on delete cascade,
  title text not null,
  description text not null default '',
  is_public boolean not null default true,
  filant_project boolean not null default false,
  created_at timestamptz not null default now());
create table if not exists project_files(
  project_id int not null references projects(id) on delete cascade,
  path text not null, mime text not null, data bytea not null,
  primary key(project_id, path));
create table if not exists awards(
  project_id int not null references projects(id) on delete cascade,
  award text not null,
  given_at timestamptz not null default now(),
  primary key(project_id, award));
create table if not exists threads(
  id serial primary key,
  user_id int not null references users(id) on delete cascade,
  title text not null, body text not null,
  created_at timestamptz not null default now());
create table if not exists replies(
  id serial primary key,
  thread_id int not null references threads(id) on delete cascade,
  user_id int not null references users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now());
alter table users add column if not exists theme text;
alter table users add column if not exists font text;
alter table projects add column if not exists image bytea;
alter table projects add column if not exists image_type text;
alter table projects add column if not exists image_at timestamptz;
`);

module.exports = { pool, init };
