/** TÜR GÜVENLİ ANAHTARLAR (site): `t("…")` yalnız TR kataloğunda VAR olan anahtarı kabul eder → yanlış anahtar `tsc -b`de kırmızı. */
import 'i18next'
import type { adminTr } from './adminResources'
import type { trKaynak } from './resources'

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation'
    resources: { translation: typeof trKaynak & typeof adminTr }
    returnNull: false
  }
}
