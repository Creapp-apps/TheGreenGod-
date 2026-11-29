import { describe, it, expect } from 'vitest'
import { nextCaseStatus } from './status'

describe('nextCaseStatus', () => {
  it('avanza un paso', () => {
    expect(nextCaseStatus('nuevo', 'avanzar')).toBe('datos_mi_argentina')
    expect(nextCaseStatus('en_evaluacion', 'avanzar')).toBe('aprobado')
  })
  it('vence desde aprobado', () => {
    expect(nextCaseStatus('aprobado', 'vencer')).toBe('vencido')
  })
  it('rechaza desde activo no aprobado', () => {
    expect(nextCaseStatus('nuevo', 'rechazar')).toBe('rechazado')
  })
  it('tira en transiciones inválidas', () => {
    expect(() => nextCaseStatus('aprobado', 'rechazar')).toThrow()
    expect(() => nextCaseStatus('vencido', 'avanzar')).toThrow()
  })
})
