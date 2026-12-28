// Author: mertaygn, cglrgrkn
/**
 * INC-D-69 (1) (Y704) — BİR SEANS BU HASTANIN MI? (hasta sayfasının "Son seanslar"ı · Seans Geçmişi'nin hasta çipi ve o süzgeçle PDF / Excel)
 * ==========================================================================================================================
 * KUSUR: ikisi de hastayı YALNIZ ADLA eşliyordu → aynı adlı iki hayvandan birinin sayfasında ötekinin seansları görünüyordu; aynı sayfadaki
 * son yapay zekâ sonucu ise kimlikle bulunuyordu (sahip kararı A-62: aynı adlı ikinci hayvan birincinin kaydını görmez).
 * KURAL: iki tarafta da kimlik varsa YALNIZ kimlik konuşur (ad değişse de seans hastada kalır). Kimliği yazılmamış ESKİ seans adla eşlenir —
 * o ad kayıtlı hastalar içinde TEKSE hastanındır, değilse "belirsiz": gösterilmez, ekranda SAYISI söylenir (tahmin edilmez).
 * INC-B-45 (1) (Y723): seansın kimliği artık KAYITLI DEĞİLSE (silinmiş yinelenen kart) ve adı bu hastanınkiyse o da "belirsiz" — eskiden
 * sessizce düşüyordu; hastaya YAZILMAZ (A-62), yalnız sayılır.
 */
import { aramaNormalize } from "@/utils/findNormalize";
import { kimlikAnahtari } from "@/utils/lastResult";

export interface SeansHastasi {
  id?: string | null;
  ad: string;
  /** Bu adı taşıyan tek kayıt mı (`adTekMi`) — kimliksiz eski seans ancak o zaman hastaya yazılır. */
  adTek: boolean;
  /** Kayıtlı bütün hastaların kimlikleri; verilmezse kimliği farklı seansın silinmiş karttan geldiği söylenemez. */
  kayitliKimlikler?: readonly (string | null | undefined)[];
}

export type SeansHastaEslesmesi = "evet" | "belirsiz" | "hayir";

/** Ad karşılaştırması: harf / aksan (`aramaNormalize`) + kenar boşluğu (telefon klavyesi "Boncuk " bırakır; INC-D-70 DG-7). */
const adAnahtari = (ad: string | null | undefined): string => aramaNormalize(ad).trim();

export function seansHastaEslesmesi(
  seans: { patient_uuid?: string | null; patient_name?: string | null },
  hasta: SeansHastasi,
): SeansHastaEslesmesi {
  const seansKimligi = kimlikAnahtari(seans.patient_uuid);
  const hastaKimligi = kimlikAnahtari(hasta.id);
  if (seansKimligi && seansKimligi === hastaKimligi) return "evet";
  if (adAnahtari(seans.patient_name) !== adAnahtari(hasta.ad)) return "hayir";
  if (seansKimligi && hastaKimligi) {
    const sahibiKayitli = hasta.kayitliKimlikler?.some((k) => kimlikAnahtari(k) === seansKimligi) ?? true;
    return sahibiKayitli ? "hayir" : "belirsiz";
  }
  return hasta.adTek ? "evet" : "belirsiz";
}

/** Kayıtlı hastalar içinde bu adı taşıyan en çok bir kayıt mı var? (kapsamdan BAĞIMSIZ: başka hekimin adaşı da belirsizlik doğurur) */
export function adTekMi(hastalar: readonly { name?: string | null }[], ad: string): boolean {
  const n = adAnahtari(ad);
  return hastalar.filter((h) => adAnahtari(h.name) === n).length <= 1;
}

/** Aynı seans iki yanıtta da gelebilir (arama + liste) → kimlikle tekil, yeniden eskiye; yeni okunan satır eskisinin yerine geçer. */
export function mergeSessions(current: any[], incoming: any[]): any[] {
  if (incoming.length === 0) return current;
  const byId = new Map([...current, ...incoming].map((x) => [x.id, x]));
  return [...byId.values()].sort((a, b) => Number(b.id) - Number(a.id));
}
