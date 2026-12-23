import assert from 'node:assert/strict'
import fs from 'node:fs'

const sql = fs.readFileSync(new URL('../supabase/fix-sorteos-reales.sql', import.meta.url), 'utf8')

assert.match(sql, /create table if not exists public\.sorteos/i)
assert.match(sql, /create table if not exists public\.sorteo_tickets/i)
assert.match(sql, /create table if not exists public\.sorteo_resultados/i)
assert.match(sql, /estado text not null[\s\S]*check \(estado in \('preparando', 'ejecutado', 'cancelado'\)\)/i)
assert.match(sql, /unique \(sorteo_id, reserva_id\)/i)
assert.match(sql, /create or replace function public\.ejecutar_sorteo\(\)/i)
assert.match(sql, /security definer/i)
assert.match(sql, /pg_advisory_xact_lock/i)
assert.match(sql, /gen_random_bytes/i)
assert.match(sql, /4294967296/i)
assert.match(sql, /auth\.jwt\(\).*app_metadata.*role/i)
assert.match(sql, /estado = 'finalizado'/i)
assert.match(sql, /pago_estado in \('confirmado', 'no_requerido'\)/i)
assert.match(sql, /reserva\.cliente_id/i)
assert.match(sql, /partition by coalesce\(reserva\.cliente_id::text, reserva\.celular\)/i)
assert.match(sql, /created_at > v_desde/i)
assert.match(sql, /created_at <= v_hasta/i)
assert.match(sql, /grant execute on function public\.ejecutar_sorteo\(\) to authenticated/i)

const cincoPavos = fs.readFileSync(new URL('../supabase/fix-sorteos-cinco-pavos.sql', import.meta.url), 'utf8')

assert.match(cincoPavos, /drop constraint if exists sorteo_resultados_sorteo_id_key/i)
assert.match(cincoPavos, /on public\.sorteo_resultados \(sorteo_id, ronda\)/i)
assert.match(cincoPavos, /on public\.sorteo_resultados \(sorteo_id, cliente_key\)/i)
assert.match(cincoPavos, /where estado = 'preparando'/i)
assert.match(cincoPavos, /v_premios constant integer := 5/i)
assert.match(cincoPavos, /resultado\.cliente_key = ticket\.cliente_key/i)
assert.match(cincoPavos, /if v_ronda = v_premios or v_total = v_ticket\.total_tickets_cliente then/i)
assert.match(cincoPavos, /'ganadores', v_ganadores/i)
assert.match(cincoPavos, /pg_advisory_xact_lock/i)
assert.match(cincoPavos, /4294967296/i)
assert.match(cincoPavos, /auth\.jwt\(\).*app_metadata.*role/i)
assert.match(cincoPavos, /grant execute on function public\.ejecutar_sorteo\(\) to authenticated/i)

const corte8pm = fs.readFileSync(new URL('../supabase/fix-sorteos-corte-8pm.sql', import.meta.url), 'utf8')

assert.match(corte8pm, /v_corte constant timestamptz := timestamptz '2026-12-22 20:00:00 America\/Lima'/i)
assert.match(corte8pm, /\(reserva\.fecha \+ \(reserva\.inicio \+ reserva\.horas\)::float8 \* interval '1 hour'\) at time zone 'America\/Lima' <= v_corte/i)
assert.match(corte8pm, /v_premios constant integer := 5/i)
assert.match(corte8pm, /grant execute on function public\.ejecutar_sorteo\(\) to authenticated/i)

const marzo = fs.readFileSync(new URL('../supabase/fix-sorteos-marzo.sql', import.meta.url), 'utf8')
assert.match(marzo, /v_inicio_tickets constant timestamptz := timestamptz '2026-12-22 21:00:00 America\/Lima'/i)
assert.match(marzo, /\(reserva\.fecha \+ reserva\.inicio::float8 \* interval '1 hour'\) at time zone 'America\/Lima' >= v_inicio_tickets/i)
assert.doesNotMatch(marzo, /v_corte/i)
assert.match(marzo, /v_premios constant integer := 5/i)
assert.match(marzo, /grant execute on function public\.ejecutar_sorteo\(\) to authenticated/i)

console.log('✔ sorteosSql.check.ts OK')
