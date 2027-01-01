/** Göz R2-38: altbilgideki © yılı sabitti, yılbaşında eskidi. Uygulamadaki eşi: frontend/ui `copyrightYear`. */
import { expect, it } from 'vitest'
import { BRAND, copyrightYear } from '../config'

it.each([['2026-06-01', 2026], ['2027-01-01T12:00:00', 2027], ['1999-05-05', BRAND.year]] as const)('%s → %i', (day, year) => {
  expect(copyrightYear(new Date(day))).toBe(year)
})
it('verilmezse bugünün yılı', () => {
  expect(copyrightYear()).toBe(Math.max(BRAND.year, new Date().getFullYear()))
})
