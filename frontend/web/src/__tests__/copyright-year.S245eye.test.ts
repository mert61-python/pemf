/** Göz R2-38: altbilgideki © yılı sabitti, yılbaşında eskidi. Uygulamadaki eşi: frontend/ui `copyrightYear`. */
import { afterEach, expect, it, vi } from 'vitest'
import { BRAND, copyrightYear } from '../config'

afterEach(() => { vi.useRealTimers() })

it.each([['2026-06-01', 2026], ['2027-01-01T12:00:00', 2027], ['1999-05-05', BRAND.year]] as const)('%s → %i', (day, year) => {
  expect(copyrightYear(new Date(day))).toBe(year)
})
it('verilmezse bugünün yılı', () => {
  vi.useFakeTimers({ now: new Date('2031-03-04T12:00:00') })
  expect(copyrightYear()).toBe(2031)
})
