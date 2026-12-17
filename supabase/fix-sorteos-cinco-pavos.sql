-- Sorteo de 5 pavos: un sorteo abierto con 5 giros, un pavo por giro.
-- Ejecutar después de fix-sorteos-reales.sql.
-- Un sorteo en estado 'preparando' es la campaña en curso: sus tickets se
-- congelan en el primer giro y se cierra ('ejecutado') al quinto ganador o
-- cuando ya no quedan clientes sin premio.

alter table public.sorteo_resultados
  add column if not exists ronda integer not null default 1 check (ronda between 1 and 5),
  add column if not exists cliente_key text;

alter table public.sorteo_resultados
  drop constraint if exists sorteo_resultados_sorteo_id_key;

create unique index if not exists sorteo_resultados_sorteo_ronda_idx
  on public.sorteo_resultados (sorteo_id, ronda);

-- Un cliente gana como máximo un pavo por sorteo.
create unique index if not exists sorteo_resultados_sorteo_cliente_idx
  on public.sorteo_resultados (sorteo_id, cliente_key);

-- Solo puede haber una campaña en curso a la vez.
create unique index if not exists sorteos_uno_en_curso_idx
  on public.sorteos ((true))
  where estado = 'preparando';

create or replace function public.ejecutar_sorteo()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $function$
declare
  v_premios constant integer := 5;
  v_usuario uuid := auth.uid();
  v_rol text := auth.jwt() -> 'app_metadata' ->> 'role';
  v_desde timestamptz;
  v_hasta timestamptz := clock_timestamp();
  v_total integer;
  v_ronda integer;
  v_bytes bytea;
  v_azar bigint;
  v_limite bigint;
  v_offset integer;
  v_ticket public.sorteo_tickets%rowtype;
  v_sorteo public.sorteos%rowtype;
  v_tickets jsonb;
  v_ganadores jsonb;
begin
  if v_usuario is null or v_rol <> 'admin' then
    raise exception using errcode = '42501', message = 'sorteo-no-autorizado';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sorteo:ejecutar', 0));

  select s.*
    into v_sorteo
    from public.sorteos as s
   where s.estado = 'preparando'
   limit 1;

  if not found then
    select s.hasta
      into v_desde
      from public.sorteos as s
     where s.estado = 'ejecutado'
     order by s.ejecutado_at desc nulls last, s.hasta desc
     limit 1;

    insert into public.sorteos (estado, desde, hasta, ejecutado_por)
    values ('preparando', v_desde, v_hasta, v_usuario)
    returning * into v_sorteo;

    with elegibles as (
      select
        reserva.id as reserva_id,
        reserva.cliente_id,
        reserva.alias,
        reserva.celular,
        reserva.created_at as reserva_created_at,
        row_number() over (order by reserva.created_at, reserva.id)::integer as numero,
        row_number() over (partition by coalesce(reserva.cliente_id::text, reserva.celular) order by reserva.created_at, reserva.id)::integer as ticket_index,
        count(*) over (partition by coalesce(reserva.cliente_id::text, reserva.celular))::integer as total_tickets_cliente
      from public.reservas as reserva
      where reserva.estado = 'finalizado'
        and reserva.pago_estado in ('confirmado', 'no_requerido')
        and (v_desde is null or reserva.created_at > v_desde)
        and reserva.created_at <= v_hasta
    )
    insert into public.sorteo_tickets (
      sorteo_id,
      reserva_id,
      numero,
      cliente_key,
      ticket_index,
      total_tickets_cliente,
      alias,
      celular,
      reserva_created_at
    )
    select
      v_sorteo.id,
      elegible.reserva_id,
      elegible.numero,
      'cliente-' || coalesce(elegible.cliente_id::text, elegible.celular),
      elegible.ticket_index,
      elegible.total_tickets_cliente,
      elegible.alias,
      elegible.celular,
      elegible.reserva_created_at
    from elegibles as elegible;

    select count(*)::integer
      into v_total
      from public.sorteo_tickets
     where sorteo_id = v_sorteo.id;

    if v_total = 0 then
      raise exception using errcode = 'P0001', message = 'sorteo-sin-tickets';
    end if;

    update public.sorteos
       set total_reservas = v_total,
           total_tickets = v_total
     where id = v_sorteo.id
    returning * into v_sorteo;
  end if;

  select count(*)::integer + 1
    into v_ronda
    from public.sorteo_resultados
   where sorteo_id = v_sorteo.id;

  -- Solo participan los tickets de clientes que aún no ganaron.
  select count(*)::integer
    into v_total
    from public.sorteo_tickets as ticket
   where ticket.sorteo_id = v_sorteo.id
     and not exists (
       select 1 from public.sorteo_resultados as resultado
        where resultado.sorteo_id = ticket.sorteo_id
          and resultado.cliente_key = ticket.cliente_key
     );

  if v_ronda > v_premios or v_total = 0 then
    raise exception using errcode = 'P0001', message = 'sorteo-sin-participantes';
  end if;

  v_limite := (4294967296 / v_total) * v_total;
  loop
    v_bytes := gen_random_bytes(4);
    v_azar := (
      get_byte(v_bytes, 0)::bigint * 16777216
      + get_byte(v_bytes, 1)::bigint * 65536
      + get_byte(v_bytes, 2)::bigint * 256
      + get_byte(v_bytes, 3)::bigint
    );
    exit when v_azar < v_limite;
  end loop;
  v_offset := (v_azar % v_total)::integer;

  select ticket.*
    into v_ticket
    from public.sorteo_tickets as ticket
   where ticket.sorteo_id = v_sorteo.id
     and not exists (
       select 1 from public.sorteo_resultados as resultado
        where resultado.sorteo_id = ticket.sorteo_id
          and resultado.cliente_key = ticket.cliente_key
     )
   order by ticket.numero
   offset v_offset
   limit 1;

  insert into public.sorteo_resultados (
    sorteo_id,
    ticket_id,
    reserva_id,
    numero,
    alias,
    celular,
    seleccionado_por,
    ronda,
    cliente_key
  )
  values (
    v_sorteo.id,
    v_ticket.id,
    v_ticket.reserva_id,
    v_ticket.numero,
    v_ticket.alias,
    v_ticket.celular,
    v_usuario,
    v_ronda,
    v_ticket.cliente_key
  );

  -- Cierra la campaña al quinto pavo o si ya no quedan clientes sin premio.
  if v_ronda = v_premios or v_total = v_ticket.total_tickets_cliente then
    update public.sorteos
       set estado = 'ejecutado',
           ejecutado_at = clock_timestamp()
     where id = v_sorteo.id
    returning * into v_sorteo;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', ticket.id,
    'reservaId', ticket.reserva_id,
    'numeroGlobal', ticket.numero,
    'clienteId', ticket.cliente_key,
    'ticketIndex', ticket.ticket_index,
    'totalTickets', ticket.total_tickets_cliente,
    'nombre', ticket.alias,
    'celular', ticket.celular
  ) order by ticket.numero), '[]'::jsonb)
    into v_tickets
    from public.sorteo_tickets as ticket
   where ticket.sorteo_id = v_sorteo.id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', ticket.id,
    'reservaId', ticket.reserva_id,
    'numeroGlobal', ticket.numero,
    'clienteId', ticket.cliente_key,
    'ticketIndex', ticket.ticket_index,
    'totalTickets', ticket.total_tickets_cliente,
    'nombre', ticket.alias,
    'celular', ticket.celular
  ) order by resultado.ronda), '[]'::jsonb)
    into v_ganadores
    from public.sorteo_resultados as resultado
    join public.sorteo_tickets as ticket on ticket.id = resultado.ticket_id
   where resultado.sorteo_id = v_sorteo.id;

  return jsonb_build_object(
    'sorteo', jsonb_build_object(
      'id', v_sorteo.id,
      'numero', v_sorteo.numero,
      'estado', v_sorteo.estado,
      'desde', v_sorteo.desde,
      'hasta', v_sorteo.hasta,
      'totalReservas', v_sorteo.total_reservas,
      'totalTickets', v_sorteo.total_tickets,
      'ejecutadoAt', v_sorteo.ejecutado_at
    ),
    'tickets', v_tickets,
    'ganadores', v_ganadores
  );
end;
$function$;

revoke all on function public.ejecutar_sorteo() from public, anon, authenticated;
grant execute on function public.ejecutar_sorteo() to authenticated;
