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
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ChevronDown, ChevronRight, Focus, Info, Play, RefreshCw, X } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { LockReason } from "@/components/ui/LockReason";
import { Notice } from "@/components/ui/Notice";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { TextField } from "@/components/ui/TextField";
import { useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { withinTapGuard } from "@/hooks/useTapGuard";
import { SIDE_BY_SIDE_MIN, type Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { modelProfili } from "@/components/domain/aiProProfiles";
import { CalibrationBadge } from "@/components/domain/aipro/CalibrationBadge";
import { DetailColumns, DetailRow, FocusSummary, type OdakOzet, type OdakSecim } from "@/components/domain/aipro/FocusSummary";
import { Trans, useTranslation } from "react-i18next";
import { ondalikMetni } from "@/i18n/lang";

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

export function AiSpecApprovalModal({
  visible, specs, meta, organName, busy, onApprove, onReject, onDismiss, surusKapali, latchReason, onYenidenHesapla, hata, hedefGosterim,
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
  /** 2.4.5 #9: cihaz kilitli (ACİL DURDUR) ya da AI Pro bu hesapta kapandı: onay sönük, nedeni düğmelerin üstünde. Reddet açık kalır. */
  latchReason?: string;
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
  const s = useDesignStyles(createStyles);
  const { width } = useResponsive();
  const [rejecting, setRejecting] = useState(false);
  /** "Vazgeç"in yerine "Onayla ve Başlat" gelir → çift basışın ikincisi reddetmekten vazgeçen kişiye seansı başlatmasın (BG92). */
  const vazgecildi = useRef(-Infinity);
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
  const onayPasif = !!busy || kirli || !!konumEski || latchReason !== undefined;
  const konumVar =
    typeof meta?.x_mm === "number" && typeof meta?.y_mm === "number" && typeof meta?.z_mm === "number";
  const guven = typeof meta?.reliability === "number" ? meta.reliability : null;
  // Düşük lokalizasyon güveni sessiz kalmamalı — hekim onaylarken bunu bilmeli.
  const dusukGuven = guven !== null && guven < 0.5;
  // S-242.1 (Y499): kuyu aralığı %3–%8 saptıysa hedef konumu kayık olabilir — onaylayan kişi bunu görmeli (eşik %8 sunucuda AYNEN).
  const kuyuAraligiUyarilari = (meta?.kapi_uyarilari ?? []).filter(
    (u) => u?.kod === "kuyu_araligi_sapti" && typeof u.sapma === "number",
  );
  const kapat = () => { setRejecting(false); setReason(""); onDismiss(); };

  const harita = !!specs.odak?.kuyular?.length;
  const genisligi = harita ? WIDE_DIALOG : NARROW_DIALOG;
  /** Geniş pencerede harita ile doz yan yana, "Yeniden hesapla" doz kutusunun yanında; dar pencerede o düğme altlıktadır (UX-085). */
  const beside = harita && width >= SIDE_BY_SIDE_MIN;

  const konumSatiri = arastirma && konumVar ? (
    <DetailRow label={t("ai.pro.onay.konumMm")} value={t("ai.pro.onay.konum", { x: ondalikMetni(meta!.x_mm!, 1), y: ondalikMetni(meta!.y_mm!, 1), z: ondalikMetni(meta!.z_mm!, 1) })} testID="ai-onay-konum" />
  ) : null;
  const guvenSatiri = guven !== null && !dusukGuven ? (
    <DetailRow label={t("ai.pro.onay.guvenAdi")} value={t("ai.ortak.yuzde", { deger: Math.round(guven * 100) })} testID="ai-onay-guven" />
  ) : null;
  /** Y860: döngü her ölçümde planı hedefin yeni yerine göre, AYNI dozla yeniden çözer (sunucu `_odak_predict`) → seansta görünen duty / faz buradakinden
   *  farklıdır; hekim bunu hata sanmasın. Değerlerin yazdığı yerin hemen altında, bir kez. */
  const yenidenHesapNotu = <Text style={s.note} testID="ai-onay-yeniden-hesap">{arastirma ? t("ai.pro.onay.yenidenHesapNotuArastirma") : t("ai.pro.onay.yenidenHesapNotu")}</Text>;
  /** UX-085: kirliyken bobin değerleri SOLUK (önceki plan); ayrı "Önceki plan — yeniden hesaplanmadı" satırı yok — tek ileti altlıkta. */
  const bobinSatirlari = (
    <View style={kirli && s.stale} testID="ai-onay-tablo">
      <DetailRow label={t("ai.pro.onay.dutySatiri")} value={rows.map((r) => ondalikMetni(r.duty * 100, 1).replace(/[.,]0$/, "")).join(" · ")} testID="ai-onay-duty" />
      <DetailRow label={t("ai.pro.onay.fazSatiri")} value={rows.map((r) => ondalikMetni(r.phase, 0)).join(" · ")} testID="ai-onay-faz" />
      {yenidenHesapNotu}
    </View>
  );
  const ayrintiDugmesi = arastirma ? (
    <View>
      {/* UX-037: sürüşten önce DEĞERLER görünür kalır — ayrıntılar kapalıyken bobin duty / faz TEK satır (kirliyken soluk, önceki plan). */}
      {ayrintiAcik ? null : (
        <Text style={[s.note, kirli && s.stale]} testID="ai-onay-tablo-ozet">
          {t("ai.pro.onay.tabloOzet", {
            duty: rows.map((r) => ondalikMetni(r.duty * 100, 0)).join(" · "),
            faz: rows.map((r) => `${ondalikMetni(r.phase, 0)}°`).join(" / "),
          })}
        </Text>
      )}
      {ayrintiAcik ? null : yenidenHesapNotu}
      <View style={s.start}>
        <Button
          variant="link" icon={ayrintiAcik ? <ChevronDown /> : <ChevronRight />} expanded={ayrintiAcik} onPress={() => setAyrintiAcik((a) => !a)}
          label={t("ai.pro.onay.ayrintilarAc")} testID="ai-onay-ayrintilar-ac"
        />
      </View>
      {/* 3B konum rozeti: karar #4 (kabin işareti ZORUNLU) — işaretsiz öneri zaten üretilmez, rozet onaylayan kişiye konumun NEYE
          dayandığını söyler. KD-3a: öneri YALNIZ lokalize karede üretilir → sabit düzlem kipinde "kabin kalibrasyonuyla ölçüldü". */}
      {ayrintiAcik ? <CalibrationBadge yontem={meta?.method} localized /> : null}
    </View>
  ) : null;

  return (
    // [S5 adım 10 / ekranB-10] ONAY SATIRI SABİT: gövde kaydırılır, "Onayla ve Başlat" her zaman görünür (8 bobinli öneride ve yatay telefonda
    // kartın altında ekran DIŞINDA kalıyordu — hekim onay veremediği için seans hiç başlamıyordu).
    <ScrollableModalCard
      visible={visible}
      onRequestClose={kapat}
      onBackdropPress={kapat}
      onClose={kapat}
      maxWidth={genisligi}
      testID="ai-onay"
      accessibilityLabel={arastirma ? t("ai.pro.onay.pencereEtiketiArastirma") : t("ai.pro.onay.pencereEtiketi")}
      icon={<Focus />}
      title={arastirma ? t("ai.pro.onay.baslikArastirma", { modelAdi, hedefAdi: secimHedefi }) : t("ai.pro.onay.baslik")}
      contentStyle={s.body}
      footer={
        <View style={s.footer}>
          {hata ? <Notice tone="danger" text={hata} testID="ai-onay-hata" /> : null}
          {kirli && !surusKapali ? <Text testID="ai-onay-kirli" style={s.warn}>{t("ai.pro.onay.kirliOnayPasif")}</Text> : null}
          {konumEski && !kirli && !surusKapali ? <Text testID="ai-onay-konum-eski" style={s.warn}>{t("ai.pro.onay.konumEskiOnayPasif")}</Text> : null}
          {/* Hata başka bir şeyse düğmenin nedeni de yazar (2.4.5 #5); başlatma kilide takıldıysa `hata` nedeni zaten söyler, yinelenmez. */}
          {latchReason && !surusKapali && !hata?.startsWith(t("guvenlik.mandal.baslik")) ? <LockReason text={latchReason} testID="ai-onay-once-kilit" /> : null}
          {rejecting ? (
            <TextField
              label={t("ai.pro.onay.redGerekcesiKayit")} accessibilityLabel={t("ai.pro.degerlendirme.redGerekcesi")} value={reason} onChangeText={setReason}
              placeholder={t("ai.pro.onay.redOrnek")} multiline
              // BG68: soluk düğmenin nedeni görünür — eskiden gerekçenin zorunlu olduğu yazmıyordu.
              hint={reason.trim() ? undefined : t("ai.pro.onay.gerekceZorunlu")} partIDs={{ hint: "ai-onay-gerekce-zorunlu" }}
            />
          ) : null}
          <View style={s.footerRow}>
            {/* ⚠️ DÜRÜSTLÜK: fantom / petri klinik bir teşhis değil — onay düğmesinin yanında, kaydırınca da görünür. */}
            {arastirma ? (
              <View style={s.disclaimer}>
                <Info color={colors.textSecondary} size={s.icon.width} />
                <View style={s.disclaimerText}>
                  <Text style={s.note}>{t("ai.pro.onay.altBaslik")}</Text>
                  {/* Y143: otomatik seçim onay anında MÜHÜRLENDİ — onaylanan hedef seans boyunca DEĞİŞMEZ (görülen = sürülen).
                      OTB T-5: kirliyken mühür metni gösterilmez (yeni seçim yeniden hesapla ile mühürlenir; başlık seçimi söyler). */}
                  {meta?.otomatik_secim && !kirli ? <Text style={s.note} testID="ai-onay-otomatik-muhur">{arastirma ? t("ai.pro.onay.otomatikMuhurArastirma", { hedefAdi }) : /* istanbul ignore next -- ULASILAMAZ: bu blok yalnız araştırmada çizilir */ t("ai.pro.onay.otomatikMuhur", { hedefAdi })}</Text> : null}
                </View>
              </View>
            ) : null}
            {/* BG75: telefonda üç düğme (Reddet · Yeniden hesapla · Onayla) tek sıraya sığmayınca alt satıra iner, soldan kesilmez. */}
            {rejecting ? (
              <View style={s.actions}>
                <Button variant="secondary" size="lg" label={t("ortak.vazgec")} onPress={() => { vazgecildi.current = Date.now(); setRejecting(false); }} />
                <Button
                  variant="danger" size="lg" label={t("ai.pro.onay.reddet")} accessibilityLabel={t("ai.pro.onay.rediOnayla")} onPress={() => onReject(reason.trim())}
                  accessibilityHint={reason.trim() ? undefined : t("ai.pro.onay.gerekceZorunlu")} disabled={!reason.trim() || busy}
                />
              </View>
            ) : (
              <View style={s.actions}>
                <Button variant="secondary" size="lg" icon={<X />} label={t("ai.pro.onay.reddet")} accessibilityLabel={t("ai.pro.onay.oneriyiReddet")} onPress={() => setRejecting(true)} disabled={busy} />
                {/* UX-085 (istem 136B G5b-3a): kirliyken "Yeniden hesapla" Onayla'nın YANINDA (eskiden gövdede, görünüm alanının dışında kalıyordu);
                    ileti tek: "Onay pasif: önce Yeniden hesapla'ya basın". Onay kapısı AYNEN (`onayPasif`).
                    INC-B-17 (Y650): sürüş KAPALIYKEN de (kedi, Y142) seçimi uygulayacak tek düğme bu; onay düğmesi "Sürüş kapalı" PASİF kalır. */}
                {!beside && kirli && onYenidenHesapla && secim ? (
                  <Button
                    variant="secondary" size="lg" icon={<RefreshCw />} label={t("ai.pro.onay.odak.yenidenHesapla")} disabled={!secim.dozGecerli || busy}
                    onPress={() => onYenidenHesapla(secim.doz as number, secim.kip, secim.kuyuDegisti ? secim.kuyu : undefined, secim.amac)}
                    testID="odak-yeniden-hesapla"
                  />
                ) : null}
                {surusKapali ? (
                  // Y142: sürüş kapalıyken onay seans BAŞLATMAZ — düğme pasif ve etiketi bunu söyler (backend de 409 verir).
                  <Button size="lg" label={t("ai.pro.onay.surusKapali")} accessibilityLabel={arastirma ? t("ai.pro.onay.surusKapaliEtiketArastirma") : t("ai.pro.onay.surusKapaliEtiket")} disabled />
                ) : (
                  <Button
                    size="lg" icon={<Play />} label={busy ? t("ai.pro.onay.baslatiliyor") : t("ai.pro.onay.onaylaBaslat")} accessibilityLabel={arastirma ? t("ai.pro.onay.onaylaEtiketArastirma") : t("ai.pro.onay.onaylaEtiket")}
                    onPress={() => { if (!withinTapGuard(vazgecildi.current)) onApprove(); }} loading={busy} disabled={onayPasif} testID="ai-onay-onayla"
                  />
                )}
              </View>
            )}
          </View>
        </View>
      }
    >
      {surusKapali ? <Notice tone="warn" text={surusKapali} testID="ai-onay-surus-kapali" /> : null}
      <Text style={s.lead}>
        {surusKapali && arastirma ? (
          <Trans i18nKey="ai.pro.onay.surusKapaliLeadArastirma" components={{ kalin: <Text style={s.bold} /> }} />
        ) : surusKapali ? (
          <Trans i18nKey="ai.pro.onay.surusKapaliLead" components={{ kalin: <Text style={s.bold} /> }} />
        ) : arastirma ? (
          <Trans i18nKey="ai.pro.onay.leadDeney" components={{ kalin: <Text style={s.bold} /> }} />
        ) : (
          <Trans i18nKey="ai.pro.onay.leadOtonom" components={{ kalin: <Text style={s.bold} /> }} />
        )}
      </Text>

      <View style={s.summary}>
        {/* D2.E15: onaylanan seansın HASTASI (mühürden) — "A için onaylat, B'ye başlat" imkânsız; hekim kimi onayladığını görür. */}
        <Meta label={arastirma ? t("hasta.sozluk.arastirma.tekilKisa") : t("hasta.sozluk.klinik.tekil")} value={specs.patient_name || t("ai.pro.onay.hastaSecilmedi")} />
        <Meta label={hedefEtiketi} value={secimHedefi} />
        <Meta label={t("kontrol.sinir.sure")} value={t("ai.pro.onay.sureDk", { duration_minutes: specs.duration_minutes })} />
        <Meta label={t("ai.pro.onay.surulenBobin")} value={`${surulen}/${rows.length}`} />
        {specs.odak ? <Meta label={t("ai.pro.onay.odak.satir.frekans")} value={t("ai.pro.onay.odak.satir.frekansDeger", { f: specs.odak.frek_hz ?? 100 })} testID="odak-frekans" /> : null}
      </View>
      {personLine ? <Text style={s.note} testID="ai-onay-seansi-yapan">{personLine}</Text> : null}

      {/* T3 · Y189: koşulsuz öneri onaylanmadan ÖNCE açıkça söylenir (doğrulanmamış konumla sürüş). */}
      {specs.kosulsuz === true ? <Notice tone="warn" text={arastirma ? t("ai.pro.onay.kosulsuzArastirma") : t("ai.pro.onay.kosulsuz")} testID="ai-onay-kosulsuz" /> : null}
      {kuyuAraligiUyarilari.map((u, i) => (
        <Notice key={`kapi-uyari-${i}`} tone="warn" text={t("ai.pro.onay.kuyuAraligiUyari", { sapma: ondalikMetni(100 * Number(u.sapma), 1) })} testID="ai-onay-kapi-uyarisi" />
      ))}
      {/* UX-037: düşük güven HER ZAMAN görünür (sessiz kalmamalı); olağan güven yüzdesi ayrıntı satırlarında. */}
      {dusukGuven ? <Notice tone="warn" text={t("ai.pro.onay.guvenDusuk", { guven: Math.round(guven! * 100) })} testID="ai-onay-guven-dusuk" /> : null}

      {/* ODAK (istem 45): faz / duty ODAK planından → hedefte beklenen alan, tavan, çevre / oran, petride kuyu haritası + doz seçici.
          UX-037 / UX-086: araştırmada ÖZET kipi — tek sayı + odak uyarısı; hesap ayrıntısı "Ayrıntılar"da. */}
      {specs.odak ? (
        <FocusSummary
          odak={specs.odak}
          busy={busy}
          onYenidenHesapla={onYenidenHesapla}
          onKirli={setKirli}
          konumEski={konumEski}
          onKonumTazele={onKonumTazele}
          onSecim={setSecim}
          ayrinti={arastirma ? ayrintiAcik : undefined}
          beside={beside}
          detailToggle={ayrintiDugmesi}
          leftRows={<>{konumSatiri}{guvenSatiri}</>}
          rightRows={bobinSatirlari}
        />
      ) : (
        <>
          {ayrintiDugmesi}
          {!arastirma || ayrintiAcik ? <DetailColumns beside={false} left={<>{konumSatiri}{guvenSatiri}</>} right={bobinSatirlari} /> : null}
        </>
      )}
      {model === "petri" ? <Text style={s.note}>{t("ai.pro.onay.petriSinirli")}</Text> : null}
    </ScrollableModalCard>
  );
}

/** Kuyu haritalı öneri iki sütundur; ötekiler tek sütun. */
const WIDE_DIALOG = 960;
const NARROW_DIALOG = 600;

function Meta({ label, value, testID }: { label: string; value: string; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.meta} testID={testID}>
      <Text style={s.note}>{label}</Text>
      <Text style={s.metaValue}>{value}</Text>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    body: { gap: d.space.lg },
    lead: { color: colors.textSecondary, fontSize: d.type.body },
    bold: { color: colors.text, fontWeight: "700" },
    summary: { flexDirection: "row", flexWrap: "wrap", columnGap: d.space.xl, rowGap: d.space.md, paddingBottom: d.space.lg, borderBottomWidth: 1, borderBottomColor: colors.line },
    meta: { flexShrink: 1, gap: 2 },
    metaValue: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    note: { color: colors.textSecondary, fontSize: d.type.small },
    warn: { color: colors.warn, fontSize: d.type.body },
    stale: { opacity: 0.4 }, // ODD B-2: önceki plan (yeniden hesaplanmadı)
    start: { flexDirection: "row" },
    icon: { width: d.type.small + 3 },
    footer: { gap: d.space.md },
    footerRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: d.space.md },
    disclaimer: { flexGrow: 1, flexShrink: 1, flexBasis: 240, flexDirection: "row", gap: d.space.sm },
    disclaimerText: { flex: 1, gap: 2 },
    // Kabına sığar: 320–360 px telefonda "Onayla ve Başlat" alta iner, "Reddet" soldan kesilmez.
    actions: { flexDirection: "row", flexWrap: "wrap", flexShrink: 1, maxWidth: "100%", justifyContent: "flex-end", gap: d.space.sm },
  });
