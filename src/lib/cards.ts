import { daysInMonth, parseISO, toISO } from './dates';

/** Un día del mes que puede no existir (31 en febrero) se recorta al último. */
function clampDay(year: number, month: number, day: number): string {
  return toISO(year, month, Math.min(day, daysInMonth(year, month)));
}

function addMonth(year: number, month: number): { year: number; month: number } {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

/** Fecha de corte del estado de cuenta en que cae una compra. */
export function cutDateFor(date: string, cutDay: number): string {
  const { year, month } = parseISO(date);
  const thisMonth = clampDay(year, month, cutDay);
  if (date <= thisMonth) return thisMonth;
  const next = addMonth(year, month);
  return clampDay(next.year, next.month, cutDay);
}

/** Fecha límite de pago de un corte: el mismo mes si el día es después del corte; si no, el siguiente. */
export function dueDateFor(cutDate: string, dueDay: number): string {
  const { year, month, day } = parseISO(cutDate);
  if (dueDay > day) return clampDay(year, month, dueDay);
  const next = addMonth(year, month);
  return clampDay(next.year, next.month, dueDay);
}

// futuro: cortes que aún no empiezan, con mensualidades de MSI ya programadas
export type StatementStatus = 'futuro' | 'abierto' | 'por_pagar' | 'vencido' | 'pagado';

export interface Statement {
  cutDate: string;
  dueDate: string;
  chargesCents: number; // compras menos reembolsos de ese corte
  paidCents: number; // lo que de tus pagos se aplicó a este corte
  pendingCents: number;
  status: StatementStatus;
}

export interface CardSummary {
  statements: Statement[]; // del más viejo al más nuevo
  dueCents: number; // lo de cortes ya cerrados que falta pagar
  nextDueDate: string | null; // la fecha límite más próxima con algo pendiente
  openCents: number; // lo que llevas en el corte que sigue abierto
  futureCents: number; // mensualidades de MSI de cortes que aún no empiezan
  balanceCents: number; // todo lo que debes a la tarjeta (cerrado + abierto)
  creditCents: number; // saldo a favor si pagaste de más
}

/**
 * Arma los estados de cuenta de una tarjeta.
 * `charges`: compras (+) y reembolsos (−) con su fecha. `paidCents`: todo lo pagado a la tarjeta.
 * Los pagos se aplican al corte más viejo primero, como hace el banco.
 */
export function buildCardSummary(
  charges: { date: string; amountCents: number }[],
  paidCents: number,
  cutDay: number,
  dueDay: number,
  today: string,
): CardSummary {
  // 1. Agrupar por fecha de corte
  const byCut = new Map<string, number>();
  for (const c of charges) {
    const cut = cutDateFor(c.date, cutDay);
    byCut.set(cut, (byCut.get(cut) ?? 0) + c.amountCents);
  }

  // El corte abierto es el primero que aún no cierra; los de después son futuros
  const openCut = cutDateFor(today, cutDay);

  // 2. Aplicar los pagos del más viejo al más nuevo
  let available = paidCents;
  const statements: Statement[] = [...byCut.keys()].sort().map((cutDate) => {
    const chargesCents = byCut.get(cutDate)!;
    const applied = Math.max(0, Math.min(available, chargesCents));
    available -= applied;
    const pendingCents = chargesCents - applied;
    const dueDate = dueDateFor(cutDate, dueDay);

    let status: StatementStatus;
    if (cutDate > openCut) status = 'futuro';
    else if (cutDate >= today) status = 'abierto';
    else if (pendingCents <= 0) status = 'pagado';
    else if (dueDate < today) status = 'vencido';
    else status = 'por_pagar';

    return { cutDate, dueDate, chargesCents, paidCents: applied, pendingCents, status };
  });

  const closed = statements.filter((s) => s.status !== 'abierto' && s.status !== 'futuro');
  const open = statements.filter((s) => s.status === 'abierto');
  const future = statements.filter((s) => s.status === 'futuro');
  const pendingClosed = closed.filter((s) => s.pendingCents > 0);
  const balanceCents = statements.reduce((t, s) => t + s.pendingCents, 0);

  return {
    statements,
    dueCents: pendingClosed.reduce((t, s) => t + s.pendingCents, 0),
    nextDueDate: pendingClosed[0]?.dueDate ?? null,
    openCents: open.reduce((t, s) => t + s.pendingCents, 0),
    futureCents: future.reduce((t, s) => t + s.pendingCents, 0),
    balanceCents,
    creditCents: Math.max(0, available),
  };
}