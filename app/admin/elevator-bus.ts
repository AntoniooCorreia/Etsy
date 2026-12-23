export type FloorId = 'etsy' | 'trading'

export const ELEVATOR_RIDE_EVENT = 'alhq:elevator-ride'

/** Dispara a viagem suave de elevador (usado pelo elevador 3D no Office/Trading e pelo elevador 2D). */
export function requestElevatorRide(from: FloorId) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<{ from: FloorId }>(ELEVATOR_RIDE_EVENT, { detail: { from } }))
}
