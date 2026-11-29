import { describe, it, expect } from 'vitest'
import { caseEventMessage } from './messages'

describe('caseEventMessage', () => {
  it('aprobado sin datos clínicos', () => {
    const m = caseEventMessage('aprobado')
    expect(m.toLowerCase()).toContain('aprob')
    expect(m.toLowerCase()).not.toMatch(/diagn[oó]stico|enfermedad/)
  })
  it('en_evaluacion menciona evaluación', () =>
    expect(caseEventMessage('en_evaluacion').toLowerCase()).toContain('evaluación'))
})
