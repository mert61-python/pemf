// Author: mertaygn, cglrgrkn
/**
 * AI ÖNERİSİ ONAY MODALI (2026-08-06, sahip kararı: "sert kapı — onaysız tedavi başlamaz")
 *
 * AI Pro artık doğrudan başlamaz: önce `/api/ai/pro/propose` ile ne uygulanacağını hesaplar,
 * bu modal hekime GÖSTERİR, hekim onaylarsa `/api/ai/pro/start` onay kimliğiyle çağrılır.
 * Onay tek kullanımlık + süreli; uygulanacak parametreler backend'de MÜHÜRLÜdür (istemci
 * onaydan sonra başka değer gönderemez — bkz. ai/ai_approval.py).
 *
 * TASARIM:
 *  * "Onayla" birincil ama otomatik-odaklı DEĞİL — kazara Enter'la otonom tedavi başlamasın.
 *  * "Reddet" GEREKÇE ister: hem denetim izi hem model iyileştirmesi için gerçek veri.
 *  * Kapatma (X / dışa tıklama) = REDDETME DEĞİL, sadece ertelemedir; öneri açık kalır ve
 *    süresi dolunca kendiliğinden geçersizleşir. Sessizce "reddedildi" saymak yanıltıcı olurdu.
 *  * Duty'ler yüzde olarak gösterilir (model 0-1 üretir) — hekim klinik birimde okur.
 */
import { useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { IconButton } from "@/components/ui/IconButton";
import { CheckCircle2, X, XCircle } from "lucide-react-native";

import { colors, radius, rf, rs, spacing, touch, typography } from "@/theme/tokens";
import { modelProfili } from "@/components/domain/aiProProfilleri";
import { KalibrasyonRozeti } from "@/components/domain/aipro/KalibrasyonRozeti";
import { OdakOzeti, type OdakOzet, type OdakSecim } from "@/components/domain/aipro/OdakOzeti";
import { Trans, useTranslation } from "react-i18next";
import i18n from "i18next";

export interface AiProposalSpecs {
  organ_id: number;
  duration_minutes: number;
  coil_ids: number[];
  /** Bobin başına duty (0-1) */
  D: number[];
  /** Bobin başına faz (derece) */
  P: number[];
  e_field: number;
  // ── Araştırma hattı (Faz 2/3) MÜHÜRLÜ yalnız-ek alanları; kedi önerisinde yok/boş ──
  /** MÜHÜRLENEN hedef modeli ("kedi" | "fantom" | "petri"). `/start` modeli BURADAN okur. */
  model?: string;
  /** Seçili hedefin adı ("Tümör 1", "Kuyu 3 · Kanserli"). */
  target_label?: string;
  /** D2.E15: MÜHÜRLENEN hasta (opak kimlik + ad) — `/start` seansı buna bağlar. Boş = hasta seçilmedi (sahipsiz). */
  patient_id?: string;
  patient_name?: string;
  /** T3 · Y189: KOŞULSUZ öneri (engeller atlandı) — mühürde; `/start` seansı bu kipte açar. Alan yoksa koşullu. */
  kosulsuz?: boolean;
  /** ODAK (istem 45): faz / duty'yi üreten planın fizik denetimi (doz, tavan, çevre, oran, konum payı, petride 24 kuyu). */
  odak?: OdakOzet;
}

export interface AiProposalMeta {
  x_mm?: number;
  y_mm?: number;
  z_mm?: number;
  reliability?: number;
  /** 3B konum yöntemi — "aruco_pnp" = kabin işaretiyle ölçüldü (karar #4: zorunlu). */
  method?: string;
  /** Y143: araştırmada "otomatik" hedef SEÇİLİ hedefin kimliğiyle mühürlendi (seans boyunca yalnız o sürülür). */
  otomatik_secim?: boolean;
  /** Kadrajda aranan özne ("hayvan" | "fantom" | "petri plakası"). */
  subject_label?: string;
  /** S-242.1 (Y499): konumu veren karenin sürüşü KESMEYEN kapı uyarıları — `kuyu_araligi_sapti` = KA KP6 %3–%8 kuyu aralığı sapması
   *  (`sapma` oran, 0.052 = %5,2). Bilinmeyen kod gösterilmez (metni katalogda yok). */
  kapi_uyarilari?: { kod: string; sapma?: number }[];
}

/** Dile uyan ondalık ayırıcı — TR ekranda "0,13" (klinik/akademik yazım), EN "0.13"; kodda nokta. */
function tr(n: number, basamak: number): string {
  return Number(n ?? 0).toFixed(basamak).replace(".", i18n.language === "en" ? "." : ",");
}

export function AiSpecApprovalModal({
  visible, specs, meta, organName, busy, onApprove, onReject, onDismiss, surusKapali, onYenidenHesapla, hata, hedefGosterim,
  konumEski, onKonumTazele, personLine,
}: {
  visible: boolean;
  specs: AiProposalSpecs | null;
  meta?: AiProposalMeta | null;
  organName?: string;
  busy?: boolean;
  onApprove: () => void;
  onReject: (reason: string) => void;
  onDismiss: () => void;
  /** Y142 (sahip 2026-10-13): doluysa bu öneriyle SÜRÜŞ BAŞLATILAMAZ — değeri NEDEN metnidir (backend `surusKapaliNedeni`).
   *  Öneri yine incelenir ve reddedilebilir; onay düğmesi pasiftir ve bunu SÖYLER (düğme etiketi gerçeği söyler). */
  surusKapali?: string;
  /** ODAK: doz / petri kipi değişince yeni öneri iste (yeni mühür). Verilmezse doz seçici gösterilmez. */
  onYenidenHesapla?: (doz: number, kip: string, kuyu?: string, amac?: string) => void;
  /** AP-B4: bu penceredeki isteğin (yeniden hesapla / onay / başlat) hatası — HER ZAMAN görünen alt şeritte, düğmelerin üstünde. */
  hata?: string;
  /** AP-22: hedefin İSTEK dilindeki gösterim adı (öneri yanıtı `hedefGosterim`). Boş / yoksa ham `specs.target_label` (eski backend, kedi). */
  hedefGosterim?: string;
  /** DS-07: "Veteriner: Ada Demir" — onayla seans kaydına yazılacak ad. Boşsa satır yok (hayvan sahibi, adsız hesap). */
  personLine?: string;
  /** ODD B-3: konum ölçümü eskidi → ODAK özetinde "Konumu tazele ve yeniden hesapla". */
  konumEski?: boolean;
  onKonumTazele?: (doz: number, kip: string, kuyu?: string, amac?: string) => void;
}) {
  const { t } = useTranslation();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  /** ODD B-2: ODAK özetindeki doz / kip / kuyu seçimi bu önerinin planından farklı → onay PASİF (onaylanan = ekranda görünen). */
  const [kirli, setKirli] = useState(false);
  /** OTB T-5: penceredeki seçim (kip + kuyu) — kirliyken başlık / hedef / mühür metni bunu söyler. */
  const [secim, setSecim] = useState<OdakSecim | null>(null);
  /** UX-037 / UX-117 (istem 136B G5b-3b): araştırma önerisinde hesap ayrıntısı (konum, kaynak, iki kip, bobin tablosu …) katlı. */
  const [ayrintiAcik, setAyrintiAcik] = useState(false);
  useEffect(() => {
    setKirli(false);
    setSecim(null);
  }, [specs]);

  if (!specs) return null;

  // L1-7.16: `?? 0` geri dönüşleri KALDIRILDI (ölüydü): mühür `coil_ids` ile `D` / `P`yi HEP 7'şer, `e_field`i HEP sayı yazar
  // (ai_router `/ai/pro/propose` → `ai_approval.create`; tip `D` / `P` / `e_field` zorunlu). Eksik değer 0 diye UYDURULMAZ (Y6).
  const rows = (specs.coil_ids || []).map((cid, i) => ({
    cid,
    duty: Number(specs.D[i]),
    phase: Number(specs.P[i]),
  }));
  const surulen = rows.filter((r) => r.duty > 0).length;
  // ── ARAŞTIRMA SUNUMU: model MÜHÜRDEN okunur (istemcinin o anki seçimi DEĞİL) — onay ekranı
  //    gerçekten neyin onaylandığını göstermek zorundadır. Alan yoksa kedi (eski öneri).
  const model = String(specs.model || "kedi");
  const arastirma = model !== "kedi";
  const modelAdi = arastirma ? modelProfili(model).baslik : "";
  const hedefEtiketi = arastirma ? modelProfili(model).hedefEtiketi : t("ai.pro.profil.kedi.hedefEtiketi");
  // AP-22: gösterim adı önce — ham VERİ etiketi ("Kuyu C6") EN arayüzde Türkçe kalıyordu (D ekran görüntüsü 14-11).
  const hedefAdi = hedefGosterim || specs.target_label || organName || `#${specs.organ_id}`;
  // OTB T-5: kirliyken başlık ve hedef SEÇİLİ kip / kuyuyu söyler (mühürdeki eski hedefi değil; onay zaten pasif).
  const secimHedefi =
    kirli && secim
      ? secim.kip === "TUM_PETRI"
        ? t("seans.aiProMod.tumPetri")
        : secim.kuyu
          ? `${hedefEtiketi} ${secim.kuyu}`
          : hedefAdi
      : hedefAdi;
  // OTB T-13: konum ölçümü 2 dk'dan eskiyken onay PASİF — onaylanan plan, ekrandaki (eski konumla hesaplanmış) plan olmalı.
  const onayPasif = !!busy || kirli || !!konumEski;
  const konumVar =
    typeof meta?.x_mm === "number" && typeof meta?.y_mm === "number" && typeof meta?.z_mm === "number";
  const guven = typeof meta?.reliability === "number" ? meta.reliability : null;
  // Düşük lokalizasyon güveni sessiz kalmamalı — hekim onaylarken bunu bilmeli.
  const dusukGuven = guven !== null && guven < 0.5;
  // S-242.1 (Y499): kuyu aralığı %3–%8 saptıysa hedef konumu kayık olabilir — onaylayan kişi bunu görmeli (eşik %8 sunucuda AYNEN).
  const kuyuAraligiUyarilari = (meta?.kapi_uyarilari ?? []).filter(
    (u) => u?.kod === "kuyu_araligi_sapti" && typeof u.sapma === "number",
  );
  /** UX-037: araştırmada ayrıntı satırları yalnız "Ayrıntılar ▸" açıkken; kedi önerisi AYNEN (her şey görünür). */
  const ayrintiGorunur = !arastirma || ayrintiAcik;

  const kapat = () => { setRejecting(false); setReason(""); onDismiss(); };

  return (
    // [S5 adım 10 / ekranB-10] ONAY SATIRI ARTIK SABİT. Kart yüzde tabanlı maxHeight ile
    // kaydırılamıyordu: 8 bobinli öneride ve yatay telefonda (yükseklik 360-430) "Onayla ve Başlat"
    // kartın altında ekran DIŞINDA kalıyordu — hekim onay veremediği için seans hiç başlamıyordu.
    // Gövde kaydırılır, eylem satırı her zaman görünür. Onay/red handler'ları DEĞİŞMEDİ.
    <ScrollableModalCard
      visible={visible}
      onRequestClose={kapat}
      onBackdropPress={kapat}
      maxWidth={rs(520)}
      testID="ai-onay"
      accessibilityLabel={t("ai.pro.onay.pencereEtiketi")}
      contentStyle={s.icerik}
      header={
        <View style={s.head}>
          <View style={{ flex: 1 }}>
            <Text style={s.title} numberOfLines={2}>
              {arastirma ? t("ai.pro.onay.baslikArastirma", { modelAdi, hedefAdi: secimHedefi }) : t("ai.pro.onay.baslik")}
            </Text>
            {/* ⚠️ DÜRÜSTLÜK: fantom/petri klinik bir teşhis değil; onaylayan kişi bunu BAŞLIKTA
                görmeli (küçük bir dipnot yeterli olmazdı). */}
            {arastirma ? <Text style={s.altBaslik}>{t("ai.pro.onay.altBaslik")}</Text> : null}
          </View>
          <IconButton label={t("ortak.kapat")} onPress={kapat}>
            <X size={rs(20)} color={colors.textMuted} />
          </IconButton>
        </View>
      }
      footer={
        <View>
        {hata ? (
          <Text testID="ai-onay-hata" style={s.hata} accessibilityRole="alert" accessibilityLiveRegion="polite">
            {`⚠️ ${hata}`}
          </Text>
        ) : null}
        {kirli && !surusKapali ? (
          <Text testID="ai-onay-kirli" style={s.hata}>{t("ai.pro.onay.kirliOnayPasif")}</Text>
        ) : null}
        {konumEski && !kirli && !surusKapali ? (
          <Text testID="ai-onay-konum-eski" style={s.hata}>{t("ai.pro.onay.konumEskiOnayPasif")}</Text>
        ) : null}
        {rejecting ? (
          <View style={s.rejectBox}>
            <Text style={s.rejectLabel}>{t("ai.pro.onay.redGerekcesiKayit")}</Text>
            <TextInput
              style={s.input}
              value={reason}
              onChangeText={setReason}
              placeholder={t("ai.pro.onay.redOrnek")}
              placeholderTextColor={colors.textSubtle}
              multiline
              accessibilityLabel={t("ai.pro.degerlendirme.redGerekcesi")}
            />
            {/* BG68: soluk düğmenin nedeni görünür — eskiden gerekçenin zorunlu olduğu yazmıyordu. */}
            {reason.trim() ? null : <Text style={s.rejectLabel} testID="ai-onay-gerekce-zorunlu">{t("ai.pro.onay.gerekceZorunlu")}</Text>}
            <View style={s.actions}>
              <TouchableOpacity style={[s.btn, s.btnGhost]} onPress={() => setRejecting(false)}>
                <Text style={s.btnGhostText}>{t("ortak.vazgec")}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.btn, s.btnDanger, (!reason.trim() || busy) && s.btnDisabled]}
                disabled={!reason.trim() || !!busy}
                onPress={() => onReject(reason.trim())}
                accessibilityRole="button"
                accessibilityLabel={t("ai.pro.onay.rediOnayla")}
                accessibilityHint={reason.trim() ? undefined : t("ai.pro.onay.gerekceZorunlu")}
                accessibilityState={{ disabled: !reason.trim() || !!busy }}
              >
                <Text style={s.btnDangerText}>{t("ai.pro.onay.reddet")}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={s.actions}>
            <TouchableOpacity
              style={[s.btn, s.btnGhost]}
              onPress={() => setRejecting(true)}
              disabled={!!busy}
              accessibilityRole="button"
              accessibilityLabel={t("ai.pro.onay.oneriyiReddet")}
            >
              <XCircle size={rs(16)} color={colors.danger} />
              <Text style={s.btnGhostText}>{t("ai.pro.onay.reddet")}</Text>
            </TouchableOpacity>
            {/* UX-085 (istem 136B G5b-3a): kirliyken "Yeniden hesapla" Onayla'nın YANINDA (eskiden gövdede, görünüm alanının dışında kalıyordu);
                ileti tek: altlıktaki "Onay pasif: önce Yeniden hesapla'ya basın". Onay kapısı AYNEN (`onayPasif`). */}
            {/* INC-B-17 (erken inceleme B:G5b-3a, Y650): sürüş KAPALIYKEN de (kedi, Y142) — gövdede düğme yok, seçimi
                uygulayacak tek düğme bu; onay düğmesi aşağıda "Sürüş kapalı" PASİF kalır. */}
            {kirli && onYenidenHesapla && secim ? (
              <TouchableOpacity
                style={[s.btn, s.btnGhost, (!secim.dozGecerli || busy) && s.btnDisabled]}
                onPress={() => onYenidenHesapla(secim.doz as number, secim.kip, secim.kuyuDegisti ? secim.kuyu : undefined, secim.amac)}
                disabled={!secim.dozGecerli || !!busy}
                accessibilityRole="button"
                accessibilityState={{ disabled: !secim.dozGecerli || !!busy }}
                testID="odak-yeniden-hesapla"
              >
                <Text style={s.btnGhostText}>{t("ai.pro.onay.odak.yenidenHesapla")}</Text>
              </TouchableOpacity>
            ) : null}
            {surusKapali ? (
              // Y142: sürüş kapalıyken onay seans BAŞLATMAZ — düğme pasif ve etiketi bunu söyler (backend de 409 verir).
              <TouchableOpacity
                style={[s.btn, s.btnPrimary, s.btnDisabled]}
                disabled
                accessibilityRole="button"
                accessibilityState={{ disabled: true }}
                accessibilityLabel={t("ai.pro.onay.surusKapaliEtiket")}
              >
                <Text style={s.btnPrimaryText}>{t("ai.pro.onay.surusKapali")}</Text>
              </TouchableOpacity>
            ) : (
            <TouchableOpacity
              style={[s.btn, s.btnPrimary, onayPasif && s.btnDisabled]}
              onPress={onApprove}
              disabled={onayPasif}
              accessibilityRole="button"
              accessibilityState={{ disabled: onayPasif }}
              accessibilityLabel={t("ai.pro.onay.onaylaEtiket")}
              testID="ai-onay-onayla"
            >
              <CheckCircle2 size={rs(16)} color="#04121F" />
              <Text style={s.btnPrimaryText}>{busy ? t("ai.pro.onay.baslatiliyor") : t("ai.pro.onay.onaylaBaslat")}</Text>
            </TouchableOpacity>
            )}
          </View>
        )}
        </View>
      }
    >
          {surusKapali ? (
            <>
              <Text style={s.surusKapali} testID="ai-onay-surus-kapali">{surusKapali}</Text>
              <Text style={s.lead}>
                <Trans i18nKey="ai.pro.onay.surusKapaliLead" components={{ kalin: <Text style={s.bold} /> }} />
              </Text>
            </>
          ) : (
          <Text style={s.lead}>
            {arastirma ? (
              <Trans i18nKey="ai.pro.onay.leadDeney" components={{ kalin: <Text style={s.bold} /> }} />
            ) : (
              <Trans i18nKey="ai.pro.onay.leadOtonom" components={{ kalin: <Text style={s.bold} /> }} />
            )}
          </Text>
          )}

          <View style={s.summary}>
            {/* D2.E15: onaylanan seansın HASTASI (mühürden) — "A için onaylat, B'ye başlat" imkânsız; hekim kimi onayladığını görür. */}
            <Meta label={arastirma ? t("hasta.sozluk.arastirma.tekilKisa") : t("hasta.sozluk.klinik.tekil")} value={specs.patient_name || t("ai.pro.onay.hastaSecilmedi")} />
            <Meta label={hedefEtiketi} value={secimHedefi} />
            <Meta label={t("kontrol.sinir.sure")} value={t("ai.pro.onay.sureDk", { duration_minutes: specs.duration_minutes })} />
            <Meta label={t("ai.pro.onay.surulenBobin")} value={`${surulen}/${rows.length}`} />
            {arastirma ? null : <Meta label={t("ai.pro.onay.eOngoru")} value={Number(specs.e_field).toFixed(4)} />}
          </View>
          {personLine ? <Text style={s.konum} testID="ai-onay-seansi-yapan">{personLine}</Text> : null}

          {/* KONUM: araştırmada dozu belirleyen tek girdi 3B konumdur → onaylayan kişi SAYIYI görmeli
              (kedi hattında panelde zaten metrik satırı var, modal kalabalıklaşmasın). */}
          {/* UX-037: araştırmada konum sayısı "Ayrıntılar"da (dozu belirleyen konum, onaylayan isterse bir dokunuşla). */}
          {arastirma && konumVar && ayrintiAcik ? (
            <Text style={s.konum} testID="ai-onay-konum">
              {t("ai.pro.onay.konum", { x: tr(meta!.x_mm!, 1), y: tr(meta!.y_mm!, 1), z: tr(meta!.z_mm!, 1) })}
            </Text>
          ) : null}

          {/* ODAK (istem 45): faz / duty ODAK planından → doz ± konum payı, tavan, çevre / oran, petride 24 kuyu haritası + doz seçici.
              Eski "hedefte · çevrede · oran" satırı (hoca modelinin birimsiz E'si) Y369 ile KALKTI (model silindi).
              UX-037 / UX-086: araştırmada ÖZET kipi — tek sayı "Hedefte ≈ …" + odak satırı; hesap ayrıntısı "Ayrıntılar ▸"da. */}
          {specs.odak ? (
            <OdakOzeti
              odak={specs.odak}
              busy={busy}
              onYenidenHesapla={onYenidenHesapla}
              onKirli={setKirli}
              konumEski={konumEski}
              onKonumTazele={onKonumTazele}
              onSecim={setSecim}
              ayrinti={arastirma ? ayrintiAcik : undefined}
            />
          ) : null}

          {/* 3B konum rozeti: karar #4 (kabin işareti ZORUNLU) — işaretsiz öneri zaten üretilmez,
              rozet onaylayan kişiye konumun NEYE dayandığını söyler. */}
          {/* KD-3a: öneri YALNIZ lokalize karede üretilir → sabit düzlem kipinde "kabin kalibrasyonuyla ölçüldü" (tezgâhta ArUco metni çıkıyordu). */}
          {arastirma && ayrintiAcik ? <KalibrasyonRozeti yontem={meta?.method} localized /> : null}

          {/* Y143: otomatik seçim onay anında MÜHÜRLENDİ — onaylanan hedef seans boyunca DEĞİŞMEZ (görülen = sürülen). */}
          {/* OTB T-5: kirliyken mühür metni gösterilmez (yeni seçim yeniden hesapla ile mühürlenir; başlık seçimi söyler). */}
          {arastirma && meta?.otomatik_secim && !kirli ? (
            <Text style={s.uyari} testID="ai-onay-otomatik-muhur">
              {t("ai.pro.onay.otomatikMuhur", { hedefAdi })}
            </Text>
          ) : null}

          {model === "petri" ? (
            <Text style={s.uyari}>{t("ai.pro.onay.petriSinirli")}</Text>
          ) : null}

          {/* T3 · Y189: koşulsuz öneri onaylanmadan ÖNCE açıkça söylenir (doğrulanmamış konumla sürüş). */}
          {specs.kosulsuz === true ? (
            <Text style={s.uyari} testID="ai-onay-kosulsuz">
              {t("ai.pro.onay.kosulsuz")}
            </Text>
          ) : null}

          {kuyuAraligiUyarilari.map((u, i) => (
            <Text key={`kapi-uyari-${i}`} style={s.uyari} testID="ai-onay-kapi-uyarisi">
              {t("ai.pro.onay.kuyuAraligiUyari", { sapma: tr(100 * Number(u.sapma), 1) })}
            </Text>
          ))}

          {/* UX-037: düşük güven HER ZAMAN görünür (sessiz kalmamalı); olağan güven yüzdesi araştırmada Ayrıntılar'da. */}
          {guven !== null && (dusukGuven || ayrintiGorunur) && (
            <Text style={[s.rel, dusukGuven && s.relWarn]}>
              {t("ai.pro.onay.guven", { guven: Math.round(guven * 100) })}
              {dusukGuven ? t("ai.pro.onay.guvenDusuk") : ""}
            </Text>
          )}

          {/* UX-037: sürüşten önce DEĞERLER görünür kalır — araştırmada bobin duty / faz TEK satır (kirliyken soluk, önceki plan); tam tablo
              Ayrıntılar'da. */}
          {arastirma ? (
            <Text style={[s.tabloOzet, kirli && s.eski]} testID="ai-onay-tablo-ozet">
              {t("ai.pro.onay.tabloOzet", {
                duty: rows.map((r) => (r.duty * 100).toFixed(0)).join(" · "),
                faz: rows.map((r) => `${r.phase.toFixed(0)}°`).join(" / "),
              })}
            </Text>
          ) : null}
          {arastirma ? (
            <TouchableOpacity
              onPress={() => setAyrintiAcik((a) => !a)}
              style={s.ayrintiDugme}
              accessibilityRole="button"
              accessibilityState={{ expanded: ayrintiAcik }}
              testID="ai-onay-ayrintilar-ac"
            >
              <Text style={s.ayrintiYazi}>{ayrintiAcik ? t("ai.pro.onay.ayrintilarKapat") : t("ai.pro.onay.ayrintilarAc")}</Text>
            </TouchableOpacity>
          ) : null}

          {/* [S5 adım 10] İç ScrollView → View: iç içe kaydırıcı Android'de dokunuşu çalıyordu.
              Tablo artık tek kaydırıcının (kart gövdesi) parçası. */}
          {/* UX-085: kirliyken tablo SOLUK (önceki plan); ayrı "Önceki plan — yeniden hesaplanmadı" satırı yok — tek ileti altlıkta. */}
          {ayrintiGorunur ? (
          <View style={[s.tableWrap, kirli && s.eski]} testID="ai-onay-tablo">
            <View style={[s.tr, s.trHead]}>
              <Text style={[s.th, s.cCoil]}>{t("ai.pro.tablo.bobin")}</Text>
              <Text style={[s.th, s.cDuty]}>{t("kontrol.bobin.duty")}</Text>
              <Text style={[s.th, s.cPhase]}>{t("kontrol.sinir.faz")}</Text>
            </View>
            {rows.map((r) => (
              <View key={r.cid} style={s.tr}>
                <Text style={[s.td, s.cCoil]}>{r.cid}</Text>
                <Text style={[s.td, s.cDuty, r.duty > 0 ? s.on : s.off]}>
                  {t("ai.ortak.yuzde", { deger: (r.duty * 100).toFixed(1) })}
                </Text>
                <Text style={[s.td, s.cPhase]}>{r.phase.toFixed(0)}°</Text>
              </View>
            ))}
          </View>
          ) : null}
    </ScrollableModalCard>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.metaCell}>
      <Text style={s.metaLabel}>{label}</Text>
      <Text style={s.metaValue}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  // Perde/kart iskeleti ScrollableModalCard'dan gelir (mutlak maxHeight + sabit eylem satırı).
  icerik: { gap: spacing.sm, paddingBottom: spacing.sm },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { color: colors.text, fontSize: rf(17), fontWeight: "800" },
  // Araştırma başlığının alt satırı: "klinik teşhis değil" mesajı başlıktan AYRILMADAN durur.
  altBaslik: { color: colors.warning, fontSize: rf(11), fontWeight: "700", marginTop: 2 },
  konum: { color: colors.text, fontSize: rf(12), fontWeight: "700" },
  uyari: { color: colors.warning, fontSize: rf(11), fontWeight: "700" },
  // Y142: sürüş kapalı bildirimi — onay satırından ÖNCE, gövdenin başında (hekim ilk bunu okur).
  surusKapali: { color: colors.warning, fontSize: rf(12), fontWeight: "800" },
  hata: { color: colors.danger, fontSize: rf(12), fontWeight: "700", marginBottom: spacing.xs },
  lead: { color: colors.textMuted, fontSize: rf(12), lineHeight: rf(18) },
  bold: { color: colors.text, fontWeight: "800" },
  summary: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.xs },
  metaCell: { minWidth: rs(96), backgroundColor: colors.bgAlt, borderRadius: radius.md, paddingVertical: spacing.xs, paddingHorizontal: spacing.sm },
  metaLabel: { color: colors.textSubtle, fontSize: typography.small },
  metaValue: { color: colors.text, fontSize: rf(13), fontWeight: "700" },
  rel: { color: colors.textMuted, fontSize: rf(11) },
  relWarn: { color: colors.warning, fontWeight: "700" },
  // maxHeight kaldırıldı: tablo artık kart gövdesiyle birlikte kayıyor (iç içe kaydırıcı yok).
  tableWrap: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md },
  eski: { opacity: 0.4 }, // ODD B-2: önceki plan (yeniden hesaplanmadı)
  tr: { flexDirection: "row", paddingVertical: rs(6), paddingHorizontal: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  trHead: { backgroundColor: colors.bgAlt },
  th: { color: colors.textSubtle, fontSize: rf(11), fontWeight: "700" },
  td: { color: colors.text, fontSize: rf(12) },
  cCoil: { width: rs(56) },
  cDuty: { flex: 1 },
  cPhase: { width: rs(64), textAlign: "right" },
  on: { color: colors.success, fontWeight: "700" },
  off: { color: colors.textSubtle },
  // UX-037: bobin değerleri tek satır + "Ayrıntılar ▸" katı (araştırma)
  tabloOzet: { color: colors.text, fontSize: rf(12) },
  ayrintiDugme: { minHeight: touch.min, justifyContent: "center", alignSelf: "flex-start" },
  ayrintiYazi: { color: colors.primary, fontSize: rf(12), fontWeight: "800" },
  rejectBox: { gap: spacing.xs },
  rejectLabel: { color: colors.textMuted, fontSize: rf(11) },
  input: { minHeight: rs(64), backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, color: colors.text, padding: spacing.sm, fontSize: rf(12), textAlignVertical: "top" },
  // BG75: telefonda üç düğme (Reddet · Yeniden hesapla · Onayla) tek sıraya sığmıyor, «Reddet» soldan kesiliyordu → alt satıra geçer
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: spacing.sm, marginTop: spacing.xs },
  // [S3] Onay/red düğmeleri: 320 px'te rs(10) dolgu ile 34 px yükseklikte kalıyordu.
  btn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: rs(6),
         minHeight: touch.min, paddingVertical: rs(10), paddingHorizontal: spacing.md, borderRadius: radius.md },
  btnPrimary: { backgroundColor: colors.cyan },
  btnPrimaryText: { color: "#04121F", fontWeight: "800", fontSize: rf(13) },
  btnDanger: { backgroundColor: colors.danger },
  btnDangerText: { color: "#fff", fontWeight: "800", fontSize: rf(13) },
  btnGhost: { borderWidth: 1, borderColor: colors.border },
  btnGhostText: { color: colors.textMuted, fontWeight: "700", fontSize: rf(13) },
  btnDisabled: { opacity: 0.5 },
});
