const formatter = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
})

// 123450 -> $1,234.50
export function formatCents(cents: number): string {
  return formatter.format(cents / 100)
}

/**
 * Convierte lo que escribe el usuario a centavos, sin usar decimales flotantes.
 * Acepta "1234", "1,234.5", "$1,234.50", " 99.9 ". Devuelve null si no es válido.
 */
export function parseMoneyToCents(input: string): number | null {
  const clean = input.trim().replace(/[$,\s]/g, '')

  // solo digitos, con punto y hasta 2 decimales opcionales
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(clean)
  if (!match) return null

  const pesos = Number(match[1])
  const centavos = Number((match[2] ?? '').padEnd(2, '0'))

  return pesos * 100 + centavos
}

const compactFormatter = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  maximumFractionDigits: 0,
});

/** 1421850 -> "$14,219" (sin centavos, para la tabla de varios periodos) */
export function formatCentsCompact(cents: number): string {
  return compactFormatter.format(cents / 100);
}