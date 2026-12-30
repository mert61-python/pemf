/** Sayfanın tek uygulama kanalı ve bellek deposu (köprü ile paneller aynı nesneleri kullanır). */
import { createChannel } from './channel';
import { t } from './i18n';
import { MemoryStorage } from './shims';

export const channel = createChannel(window, () => t('app.noReply'));
/** Uygulama yoksa (sayfa doğrudan tarayıcıda açıldı) dosya indirme tarayıcıya kalır, Elmer ve canlı seans görünmez. */
export const embedded = channel.native || window.parent !== window;

/** Cihazda saklanan iki kayıt: son kullanılan projeler ve bulmacanın günlük sonucu. Uygulama başka anahtar kabul etmez. */
const KEPT = new Set(['pemf-recent-v2', 'pemf-puzzle-v1']);
export const storage = new MemoryStorage((key, value) => {
  if (KEPT.has(key)) channel.send({ tur: 'pemf.studio.depo', is: 'yaz', anahtar: key, deger: value });
});
