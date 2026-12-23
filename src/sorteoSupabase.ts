import type { SupabaseClient } from '@supabase/supabase-js'
import type { TicketSorteo } from './sorteoDemo.js'
import { supabase } from './supabase.js'

export type EstadoSorteo = 'preparando' | 'ejecutado' | 'cancelado'

// Un premio por giro; cada cliente puede ganar solo uno.
export const PREMIOS_SORTEO = 5

export interface ResumenSorteo {
  id: string
  numero: number
  estado: EstadoSorteo
  desde: string | null
  hasta: string
  totalReservas: number
  totalTickets: number
  ejecutadoAt?: string
}

// Estado de un sorteo: si está 'preparando' es la campaña en curso y
// `tickets` es su snapshot; si está cerrado, `tickets` puede venir vacío.
export interface ResultadoSorteoRemoto {
  sorteo: ResumenSorteo
  tickets: TicketSorteo[]
  ganadores: TicketSorteo[]
}

type Registro = Record<string, unknown>

function registro(valor: unknown, nombre: string): Registro {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) throw new Error(`${nombre}-invalido`)
  return valor as Registro
}

function texto(valor: unknown, nombre: string): string {
  if (typeof valor !== 'string' || !valor) throw new Error(`${nombre}-invalido`)
  return valor
}

function entero(valor: unknown, nombre: string): number {
  const numero = typeof valor === 'number' ? valor : Number(valor)
  if (!Number.isInteger(numero)) throw new Error(`${nombre}-invalido`)
  return numero
}

function normalizarTicket(valor: unknown): TicketSorteo {
  const ticket = registro(valor, 'ticket')
  return {
    id: texto(ticket.id, 'ticket-id'),
    clienteId: texto(ticket.clienteId, 'ticket-cliente'),
    nombre: texto(ticket.nombre, 'ticket-nombre'),
    celular: texto(ticket.celular, 'ticket-celular'),
    ticketIndex: entero(ticket.ticketIndex, 'ticket-index'),
    totalTickets: entero(ticket.totalTickets, 'ticket-total'),
    numeroGlobal: entero(ticket.numeroGlobal, 'ticket-numero'),
  }
}

function normalizarResumen(valor: unknown): ResumenSorteo {
  const sorteo = registro(valor, 'sorteo')
  const estado = texto(sorteo.estado, 'sorteo-estado')
  if (!['preparando', 'ejecutado', 'cancelado'].includes(estado)) throw new Error('sorteo-estado-invalido')
  const desde = sorteo.desde === null || sorteo.desde === undefined ? null : texto(sorteo.desde, 'sorteo-desde')
  return {
    id: texto(sorteo.id, 'sorteo-id'),
    numero: entero(sorteo.numero, 'sorteo-numero'),
    estado: estado as EstadoSorteo,
    desde,
    hasta: texto(sorteo.hasta, 'sorteo-hasta'),
    totalReservas: entero(sorteo.totalReservas, 'sorteo-reservas'),
    totalTickets: entero(sorteo.totalTickets, 'sorteo-tickets'),
    ...(typeof sorteo.ejecutadoAt === 'string' ? { ejecutadoAt: sorteo.ejecutadoAt } : {}),
  }
}

export function normalizarResultadoSorteo(valor: unknown): ResultadoSorteoRemoto {
  const resultado = registro(valor, 'resultado-sorteo')
  const ticketsValor = resultado.tickets
  const ganadoresValor = resultado.ganadores
  if (!Array.isArray(ticketsValor)) throw new Error('sorteo-tickets-invalidos')
  if (!Array.isArray(ganadoresValor) || ganadoresValor.length === 0) throw new Error('sorteo-ganadores-invalidos')
  return {
    sorteo: normalizarResumen(resultado.sorteo),
    tickets: ticketsValor.map(normalizarTicket),
    ganadores: ganadoresValor.map(normalizarTicket),
  }
}

function normalizarFilaTicket(fila: unknown): TicketSorteo {
  const ticket = registro(fila, 'ticket')
  return normalizarTicket({
    id: ticket.id,
    clienteId: ticket.cliente_key,
    nombre: ticket.alias,
    celular: ticket.celular,
    ticketIndex: ticket.ticket_index,
    totalTickets: ticket.total_tickets_cliente,
    numeroGlobal: ticket.numero,
  })
}

const COLUMNAS_TICKET = 'id, numero, cliente_key, ticket_index, total_tickets_cliente, alias, celular'

function clienteSupabase(): SupabaseClient {
  if (!supabase) throw new Error('supabase-no-configurado')
  return supabase
}

function normalizarFilaSorteo(fila: unknown): ResumenSorteo {
  const registroFila = registro(fila, 'sorteo')
  return normalizarResumen({
    id: registroFila.id,
    numero: registroFila.numero,
    estado: registroFila.estado,
    desde: registroFila.desde,
    hasta: registroFila.hasta,
    totalReservas: registroFila.total_reservas,
    totalTickets: registroFila.total_tickets,
    ejecutadoAt: registroFila.ejecutado_at,
  })
}

async function leerTicketsSorteo(sorteoId: string): Promise<TicketSorteo[]> {
  const tamanoPagina = 1000
  const filas: unknown[] = []

  for (let inicioPagina = 0; ; inicioPagina += tamanoPagina) {
    const { data, error } = await clienteSupabase()
      .from('sorteo_tickets')
      .select(COLUMNAS_TICKET)
      .eq('sorteo_id', sorteoId)
      .order('numero')
      .range(inicioPagina, inicioPagina + tamanoPagina - 1)

    if (error) throw error
    filas.push(...data)
    if (data.length < tamanoPagina) break
  }

  return filas.map(normalizarFilaTicket)
}

// Último sorteo (en curso o cerrado) con sus ganadores en orden de giro.
// Los tickets solo se leen si la campaña sigue en curso.
export async function leerSorteoActualRemoto(): Promise<ResultadoSorteoRemoto | null> {
  const { data, error } = await clienteSupabase()
    .from('sorteos')
    .select('id, numero, estado, desde, hasta, total_reservas, total_tickets, ejecutado_at')
    .in('estado', ['preparando', 'ejecutado'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) throw error
  if (!data) return null
  const sorteo = normalizarFilaSorteo(data)

  const { data: resultados, error: errorResultados } = await clienteSupabase()
    .from('sorteo_resultados')
    .select(`ronda, sorteo_tickets(${COLUMNAS_TICKET})`)
    .eq('sorteo_id', sorteo.id)
    .order('ronda')

  if (errorResultados) throw errorResultados
  const ganadores = resultados.map((fila) => normalizarFilaTicket(registro(fila, 'resultado-sorteo').sorteo_tickets))
  const tickets = sorteo.estado === 'preparando' ? await leerTicketsSorteo(sorteo.id) : []

  return { sorteo, tickets, ganadores }
}

export async function ejecutarSorteoRemoto(): Promise<ResultadoSorteoRemoto> {
  const { data, error } = await clienteSupabase().rpc('ejecutar_sorteo')
  if (error) throw error
  return normalizarResultadoSorteo(data)
}
