// Author: mertaygn, cglrgrkn
/**
 * Analiz sonucu ↔ geçmiş kaydı bağı (DA-21, UX-069 kalanı).
 *
 * Her başarılı analiz kendiliğinden kaydedilir (varsayılan açık — ek dokunuş yok). Sonuç kartındaki "Geçmişe kaydet" işareti
 * (`components/domain/HistorySaveToggle`) kaldırılınca O kayıt silinir, yeniden konunca aynı bilgilerle yeniden yazılır. Bağ sonuç NESNESİYLE
 * tutulur: ekrandan çıkıp dönünce aynı sonuç aynı işareti gösterir; sonuç bırakılınca bellekten kendiliğinden düşer (WeakMap).
 */
export type KayitKimligi = number | string | null;
/** Süren / biten kayıt; yazılamadıysa null'a çözülür. */
export type KayitSozu = Promise<KayitKimligi> | null;
export interface AnalizKaydiBagi {
  yaz: () => Promise<KayitKimligi>;
  /** null = kullanıcı bu sonucu geçmişten çıkardı. */
  soz: KayitSozu;
}

const baglar = new WeakMap<object, AnalizKaydiBagi>();

/** Sonucu kaydet ve ekrandaki sonuç nesnesine bağla. */
export function kaydiBagla(sonuc: object, yaz: () => Promise<KayitKimligi>): Promise<KayitKimligi> {
  const soz = yaz();
  baglar.set(sonuc, { yaz, soz });
  return soz;
}

/** İşaret yeniden kondu: aynı kayıt aynı bilgilerle bir kez daha yazılır. */
export const kaydiYenidenYaz = (bag: AnalizKaydiBagi): void => { bag.soz = bag.yaz(); };
/** Sunucudaki kayıt silindi. */
export const kaydiUnut = (bag: AnalizKaydiBagi): void => { bag.soz = null; };

export const kayitBagi = (sonuc: object): AnalizKaydiBagi | undefined => baglar.get(sonuc);
