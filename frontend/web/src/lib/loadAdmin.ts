// Author: mertaygn, cglrgrkn
/** Yönetim sayfası ayrı dosyadır, siteyi gezen kimse indirmez. Dosya inmezse (internet yok, yeni sürüm yayımlandı) olağan «sayfa bulunamadı» çizilir. */
import NotFound from '../pages/NotFound'

export const loadAdmin = () => import('../pages/Admin').catch(() => ({ default: NotFound }))
