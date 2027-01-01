// Author: mertaygn, cglrgrkn
/**
 * ANALİZ KOŞULU + KABİN KAMERASI (T3 · Y189, sahip + Çağlar Hoca 2026-10-23).
 *
 * `KosulSecici` — "Koşullu | Koşulsuz": "engelleri tamamen kaldırdığın bir sürüm, butonla kontrol edilebilir; AI tek başına ne
 * bulacak". Petri / fantom analizinde ve AI Pro'da (araştırma modelleri) AYNI bileşen. Varsayılan KOŞULLU, seçim HATIRLANMAZ
 * (her açılışta koşullu). Kural backend'dedir (`backend/ai/src/pemf_ai/cv_common/pemf_gate.py` + petri v2 hattı): koşulsuzda engeller analizi /
 * sürüşü KESMEZ, uyarı olarak gösterilir; kabin çerçevesinde konum yoksa yine sürülmez. Bileşen yalnız seçimi taşır.
 *
 * KABİN KAMERASI (T3 · Y190, sahip 2026-10-24: "fotoğraf çek direkt kabin kamerasından çekmeliydi … kabin kamerasından çek gereksiz
 * buton"): Y189'un ayrı "Kabin kamerasından çek" düğmesi KALKTI. Bu makinede (`kabinKamerasiKullanilir`: web + yerel backend —
 * masaüstü / LattePanda) petri / fantom "Fotoğraf Çek" DOĞRUDAN seçili kabin kamerasından 1920×1080 alır (`kabinKaresiAl` →
 * `POST /api/settings/kabin-kamerasi/kare`; kalibrasyonla aynı çözünürlük), "Canlı Kamera" backend canlı oturumunu kullanır
 * (`kabinCanli*`). Telefonda / uzak tarayıcıda cihazın kendi kamerası (kamera backend'in makinesine bağlıdır). Hata metni sunucudan
 * gelir ve EYLEM söyler (`KabinKamerasiHatasi`).
 */
import React, { type ReactNode } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import i18n from "i18next";

import { Segmented } from "@/components/ai/OptionControls";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { authHeaders } from "@/services/apiClient";
import { receiveApiError } from "@/services/apiErrors";
import { korunanFetch } from "@/services/plainHttpGate";
import { backendBuMakinede } from "@/services/backendPlace";
import { serviceConfig } from "@/services/config";
import type { Design } from "@/theme/design";
import { fillWrapRow } from "@/theme/layout";
import { colors } from "@/theme/tokens";
import { aiDetayCumlesi } from "@/utils/aiErrorInfo";

export function KosulSecici({
  kosulsuz,
  onDegis,
  kilitli = false,
  yan,
  testID = "kosul-secici",
}: {
  kosulsuz: boolean;
  onDegis: (kosulsuz: boolean) => void;
  kilitli?: boolean;
  /** Seçimle aynı satırın sağ ucu; varsa açıklama satırın altına iner. Telefonda açıklama araya girer: alta inen düğmeyi anlatıyor sanılmasın. */
  yan?: ReactNode;
  testID?: string;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const phone = useDesign().phone;
  const aciklama = (
    <Text testID={`${testID}-aciklama`} style={[s.aciklama, !!yan && s.tamSatir, kosulsuz && s.uyari]}>{kosulsuz ? t("ai.kosul.kosulsuzUyari") : t("ai.kosul.kosulluAciklama")}</Text>
  );
  return (
    <View testID={testID} style={[s.kutu, !!yan && s.tamSatir]}>
      <Segmented
        accessibilityLabel={t("ai.kosul.etiket")} value={kosulsuz} onChange={onDegis} disabled={kilitli}
        items={[{ key: false, label: t("ai.kosul.kosullu"), testID: `${testID}-kosullu` }, { key: true, label: t("ai.kosul.kosulsuz"), testID: `${testID}-kosulsuz` }]}
      />
      {phone ? aciklama : null}
      {yan ? <View style={s.yan}>{yan}</View> : null}
      {phone ? null : aciklama}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    // Açıklama seçimin YANINDA; sığmazsa altına iner. Taban genişlik satırdaki yazının: kutunun kendisinde olsa, kutu alt alta dizildiği yerde BOY olurdu.
    kutu: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: d.space.md, rowGap: d.space.sm, maxWidth: "100%" },
    aciklama: { ...fillWrapRow(280), color: colors.textSecondary, fontSize: d.type.small },
    tamSatir: { flexBasis: "100%" },
    yan: { marginLeft: d.phone ? 0 : "auto" },
    uyari: { color: colors.warn },
  });

/** Analiz kamerası bu makinenin SEÇİLİ KABİN KAMERASI mı? Yalnız web + yerel backend (yerel uygulamada / uzak tarayıcıda kabin
 *  kamerası kullanıcının cihazına bağlı değildir → cihazın kendi kamerası). */
export function kabinKamerasiKullanilir(): boolean {
  return Platform.OS === "web" && backendBuMakinede();
}

/** Kabin kamerası ucunun hatası: `message` sunucunun EYLEM metni (yoksa genel metin), `durum` HTTP kodu (ağ hatasında 0). */
export class KabinKamerasiHatasi extends Error {
  durum: number;
  constructor(mesaj: string, durum: number) {
    super(mesaj);
    this.durum = durum;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function kabinIstegi(yol: string, yontem: "GET" | "POST"): Promise<any> {
  let r: Response;
  try {
    r = await korunanFetch(serviceConfig.apiBaseUrl + "/settings/kabin-kamerasi" + yol, {
      method: yontem,
      headers: { Accept: "application/json", ...authHeaders() },
    });
  } catch {
    throw new KabinKamerasiHatasi(i18n.t("ai.kabinKamerasi.hata"), 0);
  }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new KabinKamerasiHatasi(aiDetayCumlesi(receiveApiError(r, j).text, i18n.t("ai.kabinKamerasi.hata")), r.status);
  return j;
}

/** "Fotoğraf Çek" (bu makinede): seçili kabin kamerasından 1920×1080 tek kare (base64 JPEG). */
export async function kabinKaresiAl(): Promise<string> {
  const j = await kabinIstegi("/kare", "POST");
  if (!j?.image_base64) throw new KabinKamerasiHatasi(i18n.t("ai.kabinKamerasi.hata"), 0);
  return String(j.image_base64);
}

/** Canlı oturum: kamera backend'de AÇIK tutulur (kare istenmezse kendiliğinden kapanır — `cabin_camera.CANLI_ZAMAN_ASIMI_SN`). */
export async function kabinCanliBaslat(): Promise<void> {
  await kabinIstegi("/canli/baslat", "POST");
}

/** Canlı oturumun son karesi: `tam` = kalibrasyon boyutunda (analiz), değilse küçük önizleme. Oturum kapalıysa 409.
 *  T3 · Y192: oturum açık ama ilk kare henüz yoksa sunucu `hazir: false` ("bekliyor") döner → null (kapalı DEĞİL; sonraki turda yeniden
 *  istenir). Ölçülen HP kamerası: başlatma 0,3–0,5 sn, ilk kare ~0,5–1,8 sn sonra — eskiden bu arada canlı duruyordu. */
export async function kabinCanliKare(tam: boolean): Promise<string | null> {
  const j = await kabinIstegi(tam ? "/canli/kare?tam=true" : "/canli/kare", "GET");
  if (j?.hazir === false) return null;
  if (!j?.image_base64) throw new KabinKamerasiHatasi(i18n.t("ai.kabinKamerasi.hata"), 0);
  return String(j.image_base64);
}

/** Canlı oturumu kapatır (kamera bırakılır); hata yutulur — oturum zaten zaman aşımıyla da kapanır. */
export async function kabinCanliDurdur(): Promise<void> {
  try {
    await kabinIstegi("/canli/durdur", "POST");
  } catch {
    /* zaman aşımı yine kapatır */
  }
}
