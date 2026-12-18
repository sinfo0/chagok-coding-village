-- Local SQLite schema; production Supabase schema is in supabase/schema.sql.
PRAGMA foreign_keys=ON;
CREATE TABLE sessions(id text primary key,created integer not null);
CREATE TABLE missions(id text primary key,fixture text not null,enabled integer not null default 1);
CREATE TABLE equip_slots(session text references sessions(id),resident text not null,slot text not null,item text not null,primary key(session,resident,slot));
CREATE TABLE equipment(session text references sessions(id),resident text not null,item text not null,primary key(session,resident));
CREATE TABLE purchases(id integer primary key,session text not null references sessions(id),item text not null,cost integer not null,x real,y real);
CREATE TABLE progress(session text primary key references sessions(id),body text not null);
CREATE TABLE completions(session text references sessions(id),mission text,primary key(session,mission));
CREATE TABLE faqs(id integer primary key,mission text not null,question text not null,answer text not null);
CREATE TABLE notes(id integer primary key,session text not null references sessions(id),mission text not null,body text not null,status text not null default 'pending' check(status in ('pending','approved','rejected')),created integer not null);
CREATE TABLE reactions(session text references sessions(id),note integer references notes(id),kind text check(kind in ('helpful','report')),primary key(session,note,kind));
