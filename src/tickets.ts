import type { Reserva } from './types.js'

// Solo cuentan los partidos que empiezan desde las 9:00 p. m. del 22 de diciembre
// (hora de Lima, sin horario de verano). Debe coincidir con fix-sorteos-marzo.sql
// y fix-tickets-desde-22-dic-9pm.sql.
export const INICIO_TICKETS_SORTEO = '2026-12-22T21:00:00-05:00'
const INICIO_TICKETS_SORTEO_MS = Date.parse(INICIO_TICKETS_SORTEO)

export function esTicket(reserva: Reserva): boolean {
  return reserva.estado === 'finalizado'
    && (reserva.pagoEstado === 'confirmado' || reserva.pagoEstado === 'no_requerido')
}

export function cuentaParaSorteoActual(reserva: Reserva): boolean {
  const inicioMs = Date.parse(`${reserva.fecha}T00:00:00-05:00`) + reserva.inicio * 3_600_000
  return inicioMs >= INICIO_TICKETS_SORTEO_MS
}

export function contarTickets(reservas: readonly Reserva[], celular: string): number {
  return reservas.filter((reserva) => (
    reserva.celular === celular && esTicket(reserva) && cuentaParaSorteoActual(reserva)
  )).length
}
