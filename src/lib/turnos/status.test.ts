import { describe, it, expect } from 'vitest'
import { nextApptStatus } from './status'

describe('nextApptStatus', () => {
  it('pendiente_pago --confirmar--> confirmado', () => {
    expect(nextApptStatus('pendiente_pago', 'confirmar')).toBe('confirmado')
  })
  it('confirmado --atender--> atendido', () => {
    expect(nextApptStatus('confirmado', 'atender')).toBe('atendido')
  })
  it('estado terminal con evento tira', () => {
    expect(() => nextApptStatus('cancelado', 'atender')).toThrow()
  })
})
