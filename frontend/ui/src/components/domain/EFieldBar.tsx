// Author: mertaygn, cglrgrkn
/**
 * CANLI E-ALANI BARI (2026-08-06)
 *
 * Tedavi sürerken elektrik alanını gerçek zamanlı gösterir. Değer backend'de 2 Hz'de yazılır (`field/efield_live.py`):
 * ODAK seansında sürülen planın CST E'si (`kaynak: "cst"`). Y369: eski vekil model yolu (hocanın EM doz modeli + eğitim
 * aralığı etiketleri) silindi — ODAK değeri yoksa backend E göndermez (uydurma katsayıyla türetilmiş sayı YOK).
 *
 * GÖSTERİLMEME KURALLARI (kasıtlı — yanlış güvence vermemek için):
 *   * `eField` yoksa (analiz yapılmamış / seans pasif) bileşen HİÇ render olmaz.
 *     Uydurma ya da bayat bir değeri "canlı" diye göstermek operatörü yanıltır.
 *   * 5 sn'den uzun süredir YENİ hesap ALINMADIYSA "duraklandı" rozeti çıkar (bar donmuş sayıyı canlı sanmasın).
 *     Yaş, verinin bu istemciye ALINIŞ zamanından ölçülür (D6.25) — sunucu damgası yerel saatle karşılaştırılmaz.
 *   * `activeCoils === 0` iken değerler sıfırdır ve bunu açıkça yazar.
 */
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Zap } from "lucide-react-native";

import { useLiveData } from "@/context/LiveDataContext";
import { Badge } from "@/components/ui/Badge";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import type { EFieldLive } from "@/types/domain";
import { useTranslation } from "react-i18next";
import { ondalikMetni } from "@/i18n/dil";

/** Y306: canlı E değerlerinin birimi (tepe |E|, V/m — `efield_live` ve ODAK planı) — dilden bağımsız SI simgesi. */
const E_BIRIMI = "V/m";

/** UX-038: hedef / çevre oranı bu değer ve üstündeyse "hedefte yoğun", altındaysa "odak yok". */
const ODAK_ORANI = 1.1;
/** Yorum, ekranda yazan iki ondalıkla AYNI değere göre verilir (0,11 / 0,1 kayan noktada 1,0999… — "1,10 (odak yok)" yazılmasın). */
const oranYuvarla = (v: number): number => Math.round(v * 100) / 100;

export function EFieldBar() {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { snapshot } = useLiveData();
  const e = (snapshot as { eField?: EFieldLive | null } | null)?.eField ?? null;

  // Ölçek: sabit tavan YOK (model çıktısının aralığı kuruluma göre değişir) → görülen en
  // yüksek değeri tavan tut. Yalnız BÜYÜR; küçülürse bar her tikte zıplar ve okunamaz olur.
  const peakRef = useRef(0);
  const [, force] = useState(0);
  // ⚠️ D1.76 · İG-5.83 · Y6: sayı OLMAYAN değer (backend E'yi hesaplamadı: ör. çevresi olmayan ODAK kipi) `null` kalır ve '—'
  // çizilir. Eskiden 0'a çevrilip "0.0000" yazılıyordu — "ölçüldü, sıfır" okunur.
  const cancer = Number.isFinite(e?.cancer) ? (e as EFieldLive).cancer as number : null;
  const healthy = Number.isFinite(e?.healthy) ? (e as EFieldLive).healthy as number : null;
  useEffect(() => {
    const m = Math.max(cancer ?? 0, healthy ?? 0);
    if (m > peakRef.current * 1.02) {
      peakRef.current = m;
      force((n) => n + 1);
    }
  }, [cancer, healthy]);

  // Tazelik: backend 2 Hz yazar; 5 sn susmuşsa hesap durmuştur.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const zamanlayici = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(zamanlayici);
  }, []);
  // ⚠️ D6.25 (B-6.16): yaş = son YENİ hesabın bu istemciye ALINIŞINDAN beri geçen süre (yerel saat). Eskiden `now / 1000 - e.ts`
  // sunucu damgasını (efield_live `time.time()`) istemci saatiyle karşılaştırıyordu: saat kayınca (ayrı makinedeki LAN istemcisi)
  // sunucu GERİDE → az önce gelen veri "duraklandı", İLERİDE → donmuş veri süresiz "canlı". Yeni hesap = damga DEĞİŞTİ (damgasız
  // eski backend'de nesne değişti); aynı damgalı yeniden yayın (başka bir olayla gelen tam snapshot) veriyi TAZELEMEZ.
  const anahtar: unknown = e ? (Number.isFinite(e.ts) && e.ts > 0 ? e.ts : e) : null;
  const sonAnahtarRef = useRef<unknown>(null);
  const alinisRef = useRef(0);
  if (anahtar !== null && anahtar !== sonAnahtarRef.current) {
    sonAnahtarRef.current = anahtar;
    alinisRef.current = Date.now();
  }

  if (!e) return null; // ← bağlam/seans yok: bar HİÇ çıkmaz

  const stale = now - alinisRef.current > 5000;
  const peak = peakRef.current || 1;
  const pct = (v: number | null) => (v === null ? 0 : Math.max(0, Math.min(100, (v / peak) * 100)));
  // ODK10: kuyu sıvısı içindeki E mV/m düzeyinde → 0,001'in altında 3 anlamlı basamak ("0.0000" yuvarlaması "sıfır" diye okunurdu).
  // Y306: ondalık ayırıcı dile göre (TR virgül) — TEK yardımcı `ondalikMetni`.
  const fmt = (v: number | null) =>
    v === null ? "—" : v >= 1 ? ondalikMetni(v, 3) : v >= 0.001 || v === 0 ? ondalikMetni(v, 4) : ondalikMetni(v, { anlamli: 3 });
  const bMetni = Number.isFinite(e.achievedB_T) ? ondalikMetni((e.achievedB_T as number) * 1000, 2) : "—";
  const dutyMetni = Number.isFinite(e.dutySum) ? ondalikMetni(e.dutySum, 2) : "—";
  // Y306 (tezgâh 4c): "Tüm petri"de hedef satırı TÜM kuyuların ortalaması ("Hedef kuyu" değil) ve çevre kuyu yoktur.
  const tumPetri = e.ortam === "kuyu" && e.kip === "TUM_PETRI";
  // Y764 (kedi AI Pro sürüşü açık): kedide "Tümör / Sağlıklı" YAZILMAZ — hekim hayvanda tümör ölçülmüş sanırdı. Tüm Vücut'ta çevre yoktur
  // (bobinler durunca sunucu çevreye 0 yazar; o satır da çıkmaz).
  const kediTumVucut = e.kip === "KEDI_TV";
  const kediOrgan = e.kip === "KEDI_ORGAN";
  const hedefMetni = tumPetri ? t("kontrol.efield.tumKuyular") : e.ortam === "kuyu" ? t("kontrol.efield.hedefKuyu")
    : kediTumVucut ? t("kontrol.efield.tumVucut") : kediOrgan ? t("kontrol.efield.hedefOrgan") : t("kontrol.efield.tumor");
  const cevreMetni = e.ortam === "kuyu" ? t("kontrol.efield.cevreKuyular") : kediOrgan ? t("kontrol.efield.vucudunKalani") : t("kontrol.efield.saglikli");

  return (
    <View style={s.card} accessibilityLabel={t("kontrol.efield.etiket")}>
      <View style={s.head}>
        <Zap size={s.icon.width} color={colors.textSecondary} />
        <Text style={s.title}>{t("kontrol.efield.baslik")}</Text>
        <Badge tone={stale ? "warn" : "good"} label={stale ? t("kontrol.efield.duraklandi") : t("kontrol.efield.canli")} />
      </View>
      {/* ODK6 (istem 45): ODAK seansında E = sürülen planın E'si (hesaplanan; E ölçülmedi). ODK10: petri → kuyu SIVISI içinde; diğer → havada.
          Y369: eski vekil model ("yaklaşık") etiketi kalktı — backend yalnız `kaynak: "cst"` gönderir; kaynaksız değere kaynak etiketi YAZILMAZ. */}
      {e.kaynak === "cst" && e.ortam === "kuyu" ? (
        <Text testID="efield-cst-kuyu" style={s.foot}>{t("kontrol.efield.cstKuyu")}</Text>
      ) : e.kaynak === "cst" ? (
        <Text testID="efield-cst" style={s.foot}>{kediTumVucut || kediOrgan ? t("kontrol.efield.cstKedi") : t("kontrol.efield.cst")}</Text>
      ) : null}

      {/* AP-15: petri ODAK (ortam "kuyu") E'si HEDEF kuyu ve ÇEVRE kuyulardır — "Tümör / Sağlıklı" yanıltıcıydı. */}
      <Row
        label={hedefMetni}
        value={cancer}
        pct={pct(cancer)}
        tint={colors.accent}
        fmt={fmt}
      />
      {kediTumVucut || (tumPetri && healthy === null) ? null : (
        <Row
          label={cevreMetni}
          value={healthy}
          pct={pct(healthy)}
          tint={colors.good}
          fmt={fmt}
        />
      )}

      {/* UX-038: iki değer varsa yorum — "Tümör 0,0835 · Sağlıklı 0,0962" tek başına okunmuyordu (sağlıklı yüksek = odak yok).
          Çevre 0 / yoksa bölme yapılmaz, yorum uydurulmaz. */}
      {cancer !== null && healthy !== null && healthy > 0 ? (
        <Text testID="efield-oran" style={s.foot}>
          {oranYuvarla(cancer / healthy) >= ODAK_ORANI
            ? t("ai.efield.oranOdak", { oran: ondalikMetni(oranYuvarla(cancer / healthy), 2) })
            : t("ai.efield.oranOdakYok", { oran: ondalikMetni(oranYuvarla(cancer / healthy), 2) })}
        </Text>
      ) : null}
      {/* Özet KRİTİK metin (`kontrol.efield.ozet`, tools/i18n/kritik-anahtarlar.json — değeri yalnız D değiştirir): UX-038'in "Σduty gizli"
          kolu ayrı anahtarla YAPILMAZ (kritik metni listeden kaçırırdı) → KRİTİK-ADAY (Σduty'siz değer) raporda; D değiştirene dek AYNEN. */}
      <Text style={s.foot}>
        {t("kontrol.efield.ozet", { count: e.activeCoils, b: bMetni, duty: dutyMetni })}
      </Text>
      {e.activeCoils === 0 && (
        <Text style={s.foot}>{t("kontrol.efield.bobinlerDurdu")}</Text>
      )}
    </View>
  );
}

function Row({ label, value, pct, tint, fmt }: {
  label: string; value: number | null; pct: number; tint: string; fmt: (v: number | null) => string;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  return (
    <View
      style={s.row}
      accessibilityLabel={t("kontrol.efield.satirEtiketi", { label, deger: value === null ? fmt(value) : `${fmt(value)} ${E_BIRIMI}` })}
    >
      <Text style={s.label}>{label}</Text>
      <View style={s.track}>
        <View style={[s.fill, { width: `${pct}%`, backgroundColor: tint }]} />
      </View>
      <Text style={s.value}>{fmt(value)}</Text>
      {/* Y306 (tezgâh 4c): değer BİRİMLİ (V/m, tepe |E|) — ölçüm / hesap yokken ('—') birim yazılmaz */}
      {value === null ? <View style={s.birim} /> : <Text style={s.birim} testID="efield-birim">{E_BIRIMI}</Text>}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    card: { gap: d.space.sm, padding: d.layout.pad, borderWidth: 1, borderColor: colors.line, borderRadius: radius.panel, backgroundColor: colors.surface },
    head: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    icon: { width: d.control.icon },
    title: { flex: 1, color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    row: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    label: { width: "24%", minWidth: d.control.main + d.space.xl, color: colors.textSecondary, fontSize: d.type.body },
    track: { flex: 1, height: d.space.sm, borderRadius: radius.control, backgroundColor: colors.surfaceAlt, overflow: "hidden" },
    fill: { height: "100%", borderRadius: radius.control },
    value: { minWidth: d.control.main + d.space.md, textAlign: "right", color: colors.text, fontSize: d.type.body, fontWeight: "600", fontVariant: ["tabular-nums"] },
    birim: { width: d.control.icon + d.space.md, color: colors.textSecondary, fontSize: d.type.small },
    foot: { color: colors.textSecondary, fontSize: d.type.small },
  });
