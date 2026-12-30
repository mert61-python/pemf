// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #44 · Programın kayıt formu yasal metinleri bu sitede açar (`frontend/ui/src/screens/AuthScreen.tsx`). Kurulu programların içindeki
 * adres sonradan değişmez: site adresi ya da sayfa adı değişirse o bağlantılar boşa düşer.
 */
import { expect, it } from 'vitest'
import html from '../../index.html?raw'
import { LEGAL_DOCS } from '../config'

it('KRİTİK: programın açtığı üç yasal sayfa ve sitenin adresi yerinde', () => {
  expect(LEGAL_DOCS.map((d) => d.slug)).toEqual(expect.arrayContaining(['kvkk', 'kullanim-sartlari', 'gizlilik']))
  expect(html).toContain('href="https://pemf-vet-web.vercel.app/"')
})
