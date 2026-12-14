import { describe, expect, it } from 'vitest';
import { cashEffect, savingEffect } from '@/lib/cash';

describe('cashEffect', () => {
  it.each([
    ['ingreso', 'efectivo', 100],
    ['gasto', 'efectivo', -100],
    ['gasto', null, -100],
    ['gasto', 'tdc', 0],
    ['gasto', 'ahorro', 0],
    ['reembolso', 'efectivo', 100],
    ['reembolso', 'tdc', 0],
    ['pago_deuda', 'efectivo', -100],
    ['pago_deuda', 'ahorro', 0],
    ['aporte_ahorro', 'efectivo', -100],
    ['retiro_ahorro', 'efectivo', 100],
    ['pago_tarjeta', 'efectivo', -100],
    ['otro', 'efectivo', 0],
  ] as const)('%s con %s: %i', (type, pm, expected) => {
    expect(cashEffect(type, pm, 100)).toBe(expected);
  });
});

describe('savingEffect', () => {
  it('aportar sube, retirar baja, lo demás no toca el ahorro', () => {
    expect(savingEffect('aporte_ahorro', 100)).toBe(100);
    expect(savingEffect('retiro_ahorro', 100)).toBe(-100);
    expect(savingEffect('gasto', 100)).toBe(0);
  });
});