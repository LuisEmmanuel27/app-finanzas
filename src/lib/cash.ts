/** Tipo de la forma de pago con que se hizo un movimiento (null = sin forma de pago). */
export type PaymentMethodType = 'efectivo' | 'tdc' | 'ahorro' | null;

/**
 * Cuánto cambia TU EFECTIVO por un movimiento: positivo entra, negativo sale, 0 no lo toca.
 * Es la regla única del dinero: la usan el periodo, el saldo anterior y todo lo que venga.
 *
 * - Con TDC no sale efectivo: se suma a la deuda de la tarjeta (sale al pagarla).
 * - Con un ahorro como forma de pago tampoco: baja el ahorro (Fase 3).
 * - Aportar a un ahorro o pagar la tarjeta sí saca efectivo, pero no es un gasto nuevo.
 */
export function cashEffect(type: string, paymentMethodType: PaymentMethodType, amountCents: number): number {
  const viaCash = paymentMethodType === 'efectivo' || paymentMethodType === null;

  switch (type) {
    case 'ingreso':
    case 'retiro_ahorro': // del ahorro a tu bolsa
      return amountCents;
    case 'reembolso':
      return viaCash ? amountCents : 0; // con TDC baja la deuda de la tarjeta, no tu efectivo
    case 'gasto':
    case 'pago_deuda':
    case 'aportacion':
      return viaCash ? -amountCents : 0;
    case 'aporte_ahorro': // de tu bolsa al ahorro
    case 'pago_tarjeta':
      return -amountCents;
    default:
      return 0;
  }
}

/**
 * Cuánto cambia el SALDO DE UN AHORRO por un movimiento de ese ahorro.
 * Aportar lo sube y retirar lo baja (en el 3G se suma pagar con el ahorro).
 */
export function savingEffect(type: string, amountCents: number): number {
  if (type === 'aporte_ahorro') return amountCents;
  if (type === 'retiro_ahorro') return -amountCents;
  return 0;
}

/** Tipos que se muestran con signo "−" en la lista de movimientos (sale de tu bolsa). */
export const OUTFLOW_TYPES: ReadonlySet<string> = new Set([
  'gasto',
  'aporte_ahorro',
  'pago_deuda',
  'pago_tarjeta',
  'aportacion',
]);