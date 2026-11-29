import { describe, it, expect } from 'vitest'
import { computeExpiry, renewalReminderDates, todayInTz } from './dates'

describe('computeExpiry', () => {
  it('suma 3 años', () => expect(computeExpiry('2026-06-15')).toBe('2029-06-15'))
  it('clamp 29-feb a 28-feb', () => expect(computeExpiry('2028-02-29')).toBe('2031-02-28'))
})
describe('renewalReminderDates', () => {
  it('-60 y -30 días', () =>
    expect(renewalReminderDates('2029-06-15')).toEqual(['2029-04-16', '2029-05-16']))
})
describe('todayInTz', () => {
  it('día local ART', () =>
    expect(todayInTz(new Date('2026-03-02T01:00:00.000Z'), 'America/Argentina/Buenos_Aires')).toBe('2026-03-01'))
})
