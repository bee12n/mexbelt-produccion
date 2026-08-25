-- ============================================================
-- Control de Producción Mexbelt — esquema de base de datos
-- Pega TODO este archivo en Supabase > SQL Editor > New query > Run
-- ============================================================

create extension if not exists pgcrypto;

create table if not exists procesos (
  id uuid primary key default gen_random_uuid(),
  proceso text not null,
  material text not null,
  producto_nombre text not null,
  ancho_in numeric not null,
  largo_m numeric not null,
  operador text not null,
  estado text not null check (estado in ('corriendo','pausado','finalizado')),
  segmentos jsonb not null default '[]'::jsonb,
  creado_en timestamptz not null default now(),
  finalizado_en timestamptz
);

alter table procesos enable row level security;

-- IMPORTANTE: cambia estos dos correos por los reales de Ale y Ximena
-- ANTES de correr este script (o edítalos después con ALTER POLICY).
-- Deben coincidir exactamente con los correos que les crees en
-- Authentication > Users.

drop policy if exists "operadores insertan procesos" on procesos;
create policy "operadores insertan procesos"
  on procesos for insert
  to anon
  with check (true);

drop policy if exists "operadores ven procesos activos" on procesos;
create policy "operadores ven procesos activos"
  on procesos for select
  to anon
  using (estado <> 'finalizado');

drop policy if exists "operadores actualizan procesos activos" on procesos;
create policy "operadores actualizan procesos activos"
  on procesos for update
  to anon
  using (estado <> 'finalizado')
  with check (true);

drop policy if exists "admins ven todo" on procesos;
create policy "admins ven todo"
  on procesos for select
  to authenticated
  using (auth.jwt() ->> 'email' in ('ale@mexbelt.com', 'ximena@mexbelt.com'));

drop policy if exists "admins actualizan todo" on procesos;
create policy "admins actualizan todo"
  on procesos for update
  to authenticated
  using (auth.jwt() ->> 'email' in ('ale@mexbelt.com', 'ximena@mexbelt.com'))
  with check (true);

drop policy if exists "admins eliminan" on procesos;
create policy "admins eliminan"
  on procesos for delete
  to authenticated
  using (auth.jwt() ->> 'email' in ('ale@mexbelt.com', 'ximena@mexbelt.com'));

-- Habilita Realtime para que la tablet y el panel admin se actualicen
-- solos sin recargar la página.
alter publication supabase_realtime add table procesos;

-- Columnas adicionales agregadas posteriormente
alter table procesos add column if not exists subtareas jsonb not null default '[]'::jsonb;
alter table procesos add column if not exists tiempo_estimado_min numeric not null default 0;
alter table procesos add column if not exists cantidad_piezas integer not null default 0;
alter table procesos add column if not exists numero_pedido text;

-- ============================================================
-- Migración: ancho_in / largo_m  ->  ancho_mm / largo_mm
-- ------------------------------------------------------------
-- Estas dos columnas SIEMPRE guardaron milímetros; los nombres venían de una
-- versión anterior y engañaban a quien leyera la tabla (parecían pulgadas y
-- metros). Este bloque las renombra. Es idempotente: se puede correr varias
-- veces sin error, y no toca los datos, solo el nombre.
--
-- No hace falta coordinarlo con el deploy: la app lee los dos nombres y escribe
-- con el que exista (ver lib/medidas.js), así que puede correrse antes o después
-- de publicar el código.
-- ============================================================

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'procesos' and column_name = 'ancho_in'
  ) then
    alter table procesos rename column ancho_in to ancho_mm;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_name = 'procesos' and column_name = 'largo_m'
  ) then
    alter table procesos rename column largo_m to largo_mm;
  end if;
end $$;

comment on column procesos.ancho_mm is 'Ancho de la banda en MILÍMETROS.';
comment on column procesos.largo_mm is 'Largo de la banda en MILÍMETROS.';
