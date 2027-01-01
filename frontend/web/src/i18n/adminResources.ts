// Author: mertaygn, cglrgrkn
/**
 * Yönetim sayfasının yazıları (`admin.*`): sayfanın ayrı dosyasıyla iner, siteyi gezen indirmez. `resources.ts`'e KONMAZ, orası ana dosyadır.
 * `admin.*` anahtarını kullanan modül `i18n`'i buradan alır; böylece yazılar kullanılmadan önce yüklenmiştir.
 */
import i18n from './index'
import trAdmin from './tr/admin.json'
import enAdmin from './en/admin.json'

export const adminTr = {
  admin: trAdmin,
}
export const adminEn: typeof adminTr = {
  admin: enAdmin,
}
i18n.addResourceBundle('tr', 'translation', adminTr, true, true)
i18n.addResourceBundle('en', 'translation', adminEn, true, true)

export default i18n
