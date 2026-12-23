-- Reinicio de tickets para el sorteo de marzo.
-- Solo suman las reservas cuyo partido empieza desde el 22/12/2026 a las 9:00 p. m.
-- (hora de Lima). Siguen contando solo las finalizadas y pagadas al 100 %.
-- Ejecutar después de permissions.sql. Mantiene firma y permisos.

create or replace function public.contar_tickets_publicos(p_tokens text[])
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $function$
declare
  v_hashes text[];
  v_celulares text[];
  v_total integer;
begin
  if p_tokens is null or cardinality(p_tokens) not between 1 and 20 then
    raise exception using errcode = '22023', message = 'tokens_invalidos';
  end if;

  if exists (
    select 1
    from unnest(p_tokens) as token(valor)
    where token.valor is null or token.valor !~ '^[0-9a-f]{48}$'
  ) then
    raise exception using errcode = '22023', message = 'tokens_invalidos';
  end if;

  select array_agg(encode(digest(token.valor, 'sha256'), 'hex'))
  into v_hashes
  from unnest(p_tokens) as token(valor);

  select array_agg(distinct r.celular)
  into v_celulares
  from public.reservas r
  where r.token_hash = any(v_hashes);

  if v_celulares is null then
    return 0;
  end if;

  if cardinality(v_celulares) > 1 then
    raise exception using errcode = '22023', message = 'tokens_invalidos';
  end if;

  select count(*)::integer
  into v_total
  from public.reservas r
  where r.celular = any(v_celulares)
    and r.estado = 'finalizado'
    and r.pago_estado in ('confirmado', 'no_requerido')
    -- Inicio del partido = fecha + inicio, en hora de Lima.
    and (r.fecha + r.inicio::float8 * interval '1 hour') at time zone 'America/Lima'
      >= timestamptz '2026-12-22 21:00:00 America/Lima';

  return coalesce(v_total, 0);
end;
$function$;

create or replace function public.contar_tickets_por_cliente_publico(p_cliente_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $function$
begin
  if p_cliente_id is null then
    raise exception using errcode = '22023', message = 'cliente_invalido';
  end if;

  return (
    select count(*)::integer
    from public.reservas as r
    where r.cliente_id = p_cliente_id
      and r.estado = 'finalizado'
      and r.pago_estado in ('confirmado', 'no_requerido')
      -- Inicio del partido = fecha + inicio, en hora de Lima.
      and (r.fecha + r.inicio::float8 * interval '1 hour') at time zone 'America/Lima'
        >= timestamptz '2026-12-22 21:00:00 America/Lima'
  );
end;
$function$;
