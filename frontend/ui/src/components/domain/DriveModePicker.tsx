// Author: mertaygn
/**
 * DriveModePicker — bobin başına BİPOLAR / UNİPOLAR sürüş kipi seçimi.
 *
 * ── NE YAPAR ────────────────────────────────────────────────────────────────
 * Bipolar: bir bobinin İKİ PWM'i (IN_A / IN_B) dönüşümlü darbelenir → akım her
 * yarım periyotta yön değiştirir, alan ±B arasında salınır.
 * Unipolar: yalnız IN_A darbelenir, IN_B kapalı kalır → akım tek yönlü, alan 0…+B.
 *
 * ── ⚠️ İSTEK ≠ ETKİN KİP (bu bileşenin var oluş sebebi) ─────────────────────
 * Bobin 6 (sağ duvar) ve 7 (sol duvar) sürücü devreleri DONANIMSAL olarak tek
 * yönlü — ikinci yarım köprü yok. Firmware `etkin = yetenek || istek` uygular:
 * bu ikisine "bipolar" istemek hiçbir şey değiştirmez. Bu yüzden onların düğmesi
 * KİLİTLİ gösterilir; kullanıcıya basabileceği ama işe yaramayan bir düğme
 * sunmak, sessizce yok sayılan bir komut demektir.
 *
 * Kartın GERÇEKTEN uyguladığı kip ACK'in `K=` alanından gelir ve `coil.unipolar`
 * olarak canlı duruma yazılır. Firmware bildirmediyse (eski sürüm) alan `null`
 * kalır → "kart bildirmedi" yazılır; `false` varsaymak "bipolar doğrulandı"
 * yalanı olurdu.
 *
 * ── ⚠️ KİP SÜRÜŞ ANINDA GİDER ───────────────────────────────────────────────
 * Hiçbir bobin çalışmıyorken keep-alive paket GÖNDERMEZ (boşta UART sessiz).
 * Seçim kaydedilir, bir sonraki başlatmada uygulanır. Bileşen bunu açıkça yazar.
 *
 * ── ⚠️ T-c (Tezgâh-2 #6): KUTULAR GERÇEKTEN BAŞLAR ─────────────────────────
 * Eskiden her açılışta sabit varsayılandan (1-5 BİP) başlıyordu: "Hepsi Unipolar"dan sonra sayfa / dil değişince kart UNİ
 * sürerken kutular BİP yazıyordu, fark yalnız kırmızı çerçeveydi. Artık kutular backend'in KAYITLI isteğinden
 * (`unipolarIstek` — bir sonraki sürüşte karta giden), o yoksa kartın bildirdiği kipten (`unipolar`) başlar ve kayıtlı
 * istek değişince (başka istemci) eşitlenir; kartın uyguladığı kip seçimden farklıysa bu METİNLE söylenir.
 */
import { useState, useCallback, useMemo, useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Lock } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { Section } from "@/components/ui/Panel";
import { useDesignStyles } from "@/hooks/useDesign";
import { screenJustChanged } from "@/hooks/useTapGuard";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import type { CoilStatus } from "@/types/domain";
import { inResearchProfile } from "@/services/activeProfile";
import { apiPost, platformConfirm } from "@/services/apiClient";
import { STM_BOBIN_SAYISI as STM_BOBIN } from "@/services/coilVisibility";
import i18n from "i18next";
import { useTranslation } from "react-i18next";

/** TD6 · K8 (tezgâh Oturum 13): tek dokunuş, tam köprülü bobini DC bileşenli tek yönlü sürüşe KALICI geçiriyordu — onay ister.
 *  Ters yön (tek yönlüden çift yönlüye) firmware varsayılanına dönüştür; onay istemez. */
/** Sürüş sırasında kip uyuşmazlığının kırmızıya dönmesi için kesintisiz sürmesi gereken süre (kart yeni kipi bir sonraki ACK'te bildirir). */
export const UYUSMAZLIK_KALICI_MS = 3000;

export const tekYonluOnayBaslik = (): string => i18n.t("kontrol.surus.tekYonluBaslik");
export const tekYonluOnayMetni = (): string => i18n.t("kontrol.surus.tekYonluMetni");

/** TD6 · K8: kaydedilen değişikliğin SONUÇ cümlesi — neyin değiştiğini söyler ("Kaydedildi" tek başına yetmiyordu). */
export function surusKipiSonucu(onceki: boolean[], yeni: boolean[], yetenekli: boolean[]): string {
  const tek: number[] = [];
  const cift: number[] = [];
  yeni.forEach((u, i) => {
    if (!yetenekli[i] || u === onceki[i]) return;
    (u ? tek : cift).push(i + 1);
  });
  const parca: string[] = [];
  if (tek.length) parca.push(i18n.t("kontrol.surus.tekYonluParca", { count: tek.length, liste: tek.join(", ") }));
  if (cift.length) parca.push(i18n.t("kontrol.surus.ciftYonluParca", { count: cift.length, liste: cift.join(", ") }));
  if (!parca.length) return i18n.t("kontrol.surus.kipDegismedi");
  return i18n.t("kontrol.surus.sonuc", { kisim: parca.join("; ") });
}

/** Kullanıcının KAYITLI isteği (T-c): backend'in isteği → yoksa kartın bildirdiği kip → yoksa firmware varsayılanı (yetenekli bipolar). */
const kayitliKip = (c: CoilStatus | undefined): boolean =>
  typeof c?.unipolarIstek === "boolean" ? c.unipolarIstek : typeof c?.unipolar === "boolean" ? c.unipolar : c?.bipolarYetenek !== true;

/**
 * DA-10 (INC-A-44 · UX-006): "Gelişmiş ▸" katlıyken başlıkta yazan kip — görünmeyen kiple sürüş olmaz. Yalnız kipi SEÇİLEBİLEN bobinler sayılır
 * (6 ve 7 hep tek yönlü). GEÇ GELEN VERİ: canlı durumdan her çizimde; yetenek hiç bildirilmediyse kip iddia edilmez.
 */
export function kipOzeti(coils: CoilStatus[]): string {
  const secilebilir = coils.filter((c) => c.id <= STM_BOBIN && c.bipolarYetenek === true);
  const tek = secilebilir.filter(kayitliKip).map((c) => c.id).sort((a, b) => a - b);
  if (secilebilir.length === 0) return i18n.t("kontrol.surus.ozet.bilinmiyor");
  if (tek.length === 0) {
    // Yedi bobinin yedisi de çift yönlü sanılmasın: sürücüsü hep tek yönlü olanlar adıyla yazar (göz T3-12).
    const sabit = coils.filter((c) => c.id <= STM_BOBIN && c.bipolarYetenek === false).map((c) => c.id).sort((a, b) => a - b);
    return sabit.length ? i18n.t("kontrol.surus.ozet.ciftSabit", { liste: sabit.join(", ") }) : i18n.t("kontrol.surus.ozet.cift");
  }
  if (tek.length === secilebilir.length) return i18n.t("kontrol.surus.ozet.tek");
  return i18n.t("kontrol.surus.ozet.karisik", { liste: tek.join(", ") });
}

export function DriveModePicker({
  coils,
  stmConnected,
  disabled = false,
  katli = false,
}: {
  coils: CoilStatus[];
  stmConnected: boolean;
  disabled?: boolean;
  /** DA-10: "Gelişmiş ▸" katlı — seçici çizilmez ama takılı kalır: kart seçilenden BAŞKA kiple sürüyorsa kırmızı uyarı yine görünür. */
  katli?: boolean;
}) {
  const { t } = useTranslation();
  const deney = inResearchProfile(); // Y861: araştırmada seansın adı «deney»
  const s = useDesignStyles(createStyles);
  const stmCoils = useMemo(
    () =>
      Array.from({ length: STM_BOBIN }, (_, i) => coils.find((c) => c.id === i + 1) ?? ({ id: i + 1 } as CoilStatus)),
    [coils],
  );

  // Yetenek: bipolar sürülebilen bobinler. A-65 (sahip): YALNIZ backend'in bildirdiği `bipolarYetenek` alanından — eski `id <= 5`
  // yedeği kalktı. Alan yoksa bipolar İSTENMEZ (kilitli): bildirilmeyen yetenek varsayılmaz.
  const bipolarYetenek = useCallback((c: CoilStatus) => c.bipolarYetenek === true, []);

  // Kullanıcı isteği. T-c: başlangıç backend'in KAYITLI isteği → yoksa kartın bildirdiği kip → yoksa varsayılan (yeteneksiz
  // bobin unipolar, yetenekli bipolar — firmware / backend varsayılanı `istenen maske = 0`).
  const [istek, setIstek] = useState<boolean[]>(() =>
    Array.from({ length: STM_BOBIN }, (_, i) => kayitliKip(coils.find((k) => k.id === i + 1))),
  );
  const [gonderiliyor, setGonderiliyor] = useState(false);
  /** Son gönderimin sonuç yazısı; `bekleyen`: kartın uygulaması beklenen bobinlerin sıraları (gönderilemeyen seçimde boş). */
  const [durum, setDurum] = useState<{ metin: string; bekleyen: number[] } | null>(null);
  const yetenekliDizi = useMemo(() => stmCoils.map((c) => bipolarYetenek(c)), [stmCoils, bipolarYetenek]);

  // T-c: kayıtlı istek değişince (başka istemci / gönderimden sonra yayın) kutular backend'in gerçeğine eşitlenir. Gönderim
  // sürerken eşitlenmez (yanıt beklenir); gönderim düşerse kutular yine backend'deki (değişmemiş) isteğe döner.
  const sunucuIstegi = stmCoils.map((c) => (typeof c.unipolarIstek === "boolean" ? (c.unipolarIstek ? "1" : "0") : "-")).join("");
  useEffect(() => {
    if (gonderiliyor || sunucuIstegi.includes("-")) return;
    setIstek((eski) => {
      const yeni = sunucuIstegi.split("").map((x) => x === "1");
      return eski.length === yeni.length && eski.every((u, i) => u === yeni[i]) ? eski : yeni;
    });
  }, [sunucuIstegi, gonderiliyor]);

  const gonder = useCallback(
    async (yeni: boolean[]) => {
      const onceki = istek;
      // K8: yetenekli bir bobin çift yönlüden TEK YÖNLÜYE geçiyorsa onay; vazgeçilirse hiçbir şey değişmez/gönderilmez.
      if (yeni.some((u, i) => u && !onceki[i] && yetenekliDizi[i])) {
        const onay = await platformConfirm(tekYonluOnayBaslik(), tekYonluOnayMetni(), t("kontrol.surus.tekYonluYap"));
        if (!onay) return;
      }
      setIstek(yeni);
      setGonderiliyor(true);
      setDurum(null);
      try {
        const res = await apiPost<{ status?: string; etkin?: boolean[] } | null>(
          "/coil/surus_kipi",
          { unipolar: yeni },
          null, // fallback: ağ/HTTP hatasında null → aşağıdaki "Gönderilemedi" dalı
        );
        if (res?.status === "success") {
          setDurum({
            metin: surusKipiSonucu(onceki, yeni, yetenekliDizi),
            bekleyen: yeni.flatMap((u, i) => (yetenekliDizi[i] && u !== onceki[i] ? [i] : [])),
          });
        } else {
          // ⚠️ Başarısızlık SESSİZ KALMAZ: istek geri alınmaz ama kullanıcı kipin
          // gitmediğini görür, yoksa arayüz "bipolar" gösterirken kart unipolar sürer.
          setDurum({ metin: t("kontrol.surus.gonderilemedi"), bekleyen: [] });
        }
      } catch {
        /* istanbul ignore next -- SAVUNMA: apiPost fırlatmaz (fallback döner), sonuç eşlemesi saf */
        setDurum({ metin: t("kontrol.surus.gonderilemedi"), bekleyen: [] });
      } finally {
        setGonderiliyor(false);
      }
    },
    [istek, yetenekliDizi, t],
  );

  const cevir = useCallback(
    (idx: number) => {
      if (screenJustChanged()) return; // hasta listesinden seçime çift basış, liste kapanınca buraya düşer (2.4.5)
      const yeni = istek.slice();
      yeni[idx] = !yeni[idx];
      void gonder(yeni);
    },
    [istek, gonder],
  );

  const hepsi = useCallback(
    (unipolar: boolean) => {
      if (screenJustChanged()) return;
      // Yeteneksiz bobin DAİMA unipolar kalır — "Hepsi Bipolar" onları da çevirir gibi
      // görünmesin diye istek dizisinde bile true bırakılır.
      void gonder(stmCoils.map((c) => (bipolarYetenek(c) ? unipolar : true)));
    },
    [stmCoils, bipolarYetenek, gonder],
  );

  const kilitli = disabled || gonderiliyor || !stmConnected;
  // Y472 (2) (sahip, tezgâh 09-12): seans DIŞI sürüşte kip değişikliği SERBEST (KT1 f: karta anında uygulanır) — operatöre söylenir.
  const surusVar = stmCoils.some((c) => c.running === true);
  // "…bir sonraki başlatmada uygulanır" sözü, sürüşte kart o bobinlerde seçilen kipi bildirince tutulmuştur: yazı kalkar.
  const bekleyen = durum?.bekleyen ?? [];
  const uygulandi = surusVar && bekleyen.length > 0 && bekleyen.every((i) => stmCoils[i].unipolar === istek[i]);
  useEffect(() => {
    if (uygulandi) setDurum(null);
  }, [uygulandi]);

  // T-c: kartın UYGULADIĞI kip seçimden farklı olan bobinler (kart bildirmediyse karşılaştırılmaz) — metinle söylenir.
  const farkli = stmCoils
    .filter((c, i) => typeof c.unipolar === "boolean" && c.unipolar !== (bipolarYetenek(c) ? istek[i] : true))
    .map((c) => c.id);
  // İstem 110 R1 (tezgâh 09-12, sahip "neden hata"): kip karta sürüş paketiyle gider → sürüş YOKKEN uyuşmazlık beklenen durumdur:
  // NÖTR "kaydedildi, başlatınca uygulanır". Kırmızı (metin + çerçeve) YALNIZ sürüş sırasında aynı uyuşmazlık
  // `UYUSMAZLIK_KALICI_MS`'den uzun SÜRERSE (geçişte kart yeni kipi bir sonraki ACK'te bildirir). Küme / sürüş değişince süre baştan.
  const farkliAnahtar = farkli.join(", ");
  const [kaliciAnahtar, setKaliciAnahtar] = useState<string | null>(null);
  useEffect(() => {
    if (!surusVar || !farkliAnahtar) return undefined;
    const id = setTimeout(() => setKaliciAnahtar(farkliAnahtar), UYUSMAZLIK_KALICI_MS);
    return () => {
      clearTimeout(id);
      setKaliciAnahtar(null);
    };
  }, [surusVar, farkliAnahtar]);
  const uyusmazlikKalici = surusVar && farkli.length > 0 && kaliciAnahtar === farkliAnahtar;

  const uyusmazlikSatiri = uyusmazlikKalici ? (
    <Text style={[s.note, s.mismatchText]} testID="surus-kipi-uyusmazlik">
      {t("kontrol.surus.uyusmazlik", { count: farkli.length, liste: farkliAnahtar })}
    </Text>
  ) : null;
  if (katli) return uyusmazlikSatiri;

  return (
    <Section title={t("kontrol.surus.baslik")} hint={t("kontrol.surus.aciklama")}>
      {/* KT1-f (istem 89 · Y395): seans sürerken kilit SESSİZ değil — kip ancak durdurup yeniden başlatınca değişir; seçilen kip
          İLK Başlat'ın paketinde karta gider (sunucu kaydeder, başlatma paketi taşır). Kilit nedeni: tek çağıran `isActive` verir. */}
      {disabled && <Text style={s.note}>{deney ? t("kontrol.surus.seansKilitliArastirma") : t("kontrol.surus.seansKilitli")}</Text>}
      {!disabled && surusVar && <Text style={s.note}>{deney ? t("kontrol.surus.seansDisiAnindaArastirma") : t("kontrol.surus.seansDisiAninda")}</Text>}

      {/* Sonuç basılan düğmenin üstünde: kutuların altındayken kısa ekranda görünmüyordu (YE-9 ile aynı kusur). */}
      {durum && <Text style={[s.note, s.result]} testID="surus-kipi-sonuc">{durum.metin}</Text>}
      <View style={s.row}>
        <Button variant="secondary" grow label={t("kontrol.surus.hepsiBipolar")} accessibilityLabel={t("kontrol.surus.hepsiBipolarEtiketi")}
          onPress={() => hepsi(false)} disabled={kilitli} />
        <Button variant="secondary" grow label={t("kontrol.surus.hepsiUnipolar")} accessibilityLabel={t("kontrol.surus.hepsiUnipolarEtiketi")}
          onPress={() => hepsi(true)} disabled={kilitli} />
      </View>

      <View style={[s.row, s.wrap]}>
        {stmCoils.map((c, i) => {
          const yetenekli = bipolarYetenek(c);
          const uni = yetenekli ? istek[i] : true;
          // Kartın bildirdiği ETKİN kip. null/undefined → henüz bildirmedi.
          const etkin = typeof c.unipolar === "boolean" ? c.unipolar : null;
          const uyusmazlik = uyusmazlikKalici && etkin !== null && etkin !== uni;
          return (
            <Pressable
              key={c.id}
              style={[s.box, !uni && s.boxTwoWay, !yetenekli && s.boxLocked, uyusmazlik && s.boxMismatch]}
              onPress={() => cevir(i)}
              disabled={kilitli || !yetenekli}
              accessibilityRole="button"
              accessibilityLabel={
                t("kontrol.surus.kutuEtiketi", { id: c.id, tip: uni ? t("kontrol.surus.tipUnipolar") : t("kontrol.surus.tipBipolar") }) +
                // A-65: "yalnız unipolar" yalnız backend `bipolarYetenek:false` BİLDİRDİYSE; alan yoksa yetenek bilinmiyor (yine kilitli).
                (yetenekli ? "" : c.bipolarYetenek === false ? t("kontrol.surus.kutuKilitli") : t("kontrol.surus.kutuYetenekBildirilmedi")) +
                (etkin === null ? t("kontrol.surus.kutuBildirmedi") : t("kontrol.surus.kutuUyguladi", { tip: etkin ? t("kontrol.surus.tipUnipolar") : t("kontrol.surus.tipBipolar") }))
              }
            >
              {/* Kip yalnız RENKLE anlatılmaz: kutuda METİN de var. */}
              <Text style={[s.boxNumber, !yetenekli && s.boxQuiet]}>{c.id}</Text>
              <Text style={[s.boxMode, (kilitli || !yetenekli) && s.boxQuiet]}>{uni ? t("kontrol.surus.uni") : t("kontrol.surus.bip")}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={s.lockLine}>
        <Lock color={colors.textSecondary} size={s.lockIcon.width} />
        <Text style={[s.note, s.fill]}>{t("kontrol.surus.bobin67")}</Text>
      </View>
      {stmCoils.every((c) => typeof c.unipolar !== "boolean") ? (
        <Text style={s.note}>{t("kontrol.surus.uygulananKip")}</Text>
      ) : (
        <Text style={s.note}>
          {t("kontrol.surus.uyguladigi")}{" "}
          {stmCoils
            .map((c) => `${c.id}:${typeof c.unipolar === "boolean" ? (c.unipolar ? t("kontrol.surus.uni") : t("kontrol.surus.bip")) : "—"}`)
            .join("  ")}
        </Text>
      )}
      {uyusmazlikSatiri}
      {!surusVar && farkli.length > 0 && (
        <Text style={s.note}>
          {t("kontrol.surus.kayitliBaslatincaUygulanir", { count: farkli.length, liste: farkliAnahtar })}
        </Text>
      )}
      {!stmConnected && <Text style={[s.note, s.result]}>{t("kontrol.surus.stmBagliDegil")}</Text>}
    </Section>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    fill: { flex: 1 },
    row: { flexDirection: "row", gap: d.space.sm },
    wrap: { flexWrap: "wrap" },
    // Yedi kutu yan panele TEK sırada sığar (tasarım s. 25). Telefonda eni "Bobin Seçimi"ninkiyle (`CoilPicker`) aynıdır: aynı bobin iki
    // kartta aynı yerde durur.
    box: {
      ...(d.phone ? { width: d.control.main } : { flexGrow: 1, flexBasis: d.control.min, maxWidth: d.control.main }),
      minHeight: d.control.min,
      paddingVertical: d.space.xs,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: colors.controlLine,
      borderRadius: radius.control,
    },
    boxTwoWay: { borderWidth: 2, borderColor: colors.accent, backgroundColor: colors.accentSoft },
    boxLocked: { borderStyle: "dashed" },
    boxMismatch: { borderWidth: 2, borderStyle: "solid", borderColor: colors.dangerLine },
    boxNumber: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    boxMode: { color: colors.text, fontSize: d.type.small - 1, fontWeight: "600" },
    boxQuiet: { color: colors.textSecondary },
    lockLine: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    lockIcon: { width: d.type.body },
    note: { color: colors.textSecondary, fontSize: d.type.small },
    result: { color: colors.text },
    mismatchText: { color: colors.dangerText, fontWeight: "600" },
  });
