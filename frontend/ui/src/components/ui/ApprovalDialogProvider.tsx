// Author: mertaygn, cglrgrkn
/**
 * UYGULAMA İÇİ ONAY / UYARI PENCERESİ — YH-A4 (Tezgâh-2 listesi 4). Ayrıntı: `services/okBridge.ts`.
 *
 * Kök düzende (`app/_layout.tsx`) bir kez takılır; `platformConfirm` / `platformAlert` (web ve Android uygulaması) buraya düşer. İstekler SIRAYLA
 * gösterilir (aynı anda gelen ikinci soru birincinin yanıtını ezmez). Esc / geri tuşu = "Vazgeç" (onay türünde false).
 * GÜVENLİK UYARISI (H4-D.4): `guvenlik` işaretli uyarı sıraya girmez — açık sorunun önüne çıkar; kapanınca soru yanıtsız yerinde durur.
 * Yoksa «cihazın gücünü kesin» uyarısı, soru yanıtlanana dek arkada kalırdı.
 * SÜREN SÜRÜŞE DAYANAN SORU (YENİ-A16): `seansaBagli` soru ACİL DURDUR'a basılınca, kilit takılınca ya da sürüş kendiliğinden bitince
 * vazgeçilmiş sayılır — ekranda «7 bobin çalışıyor» yanlışı kalmaz, arkasındaki iş yapılmaz, kilit kutusu açıkta görünür.
 * AZ ÖNCE AÇILAN SORU (2.4.5): her onay sorusunun düğmeleri, Esc ve geri tuşu ilk `SWAP_GUARD_MS` boyunca basış almaz (görünüş değişmez); soruyu
 * açan düğmeye çift dokunuş, soruyu okutmadan yanıtlamasın. YERİNE GEÇEN PENCERE (H4T4) uyarı da olsa bekler: bir öncekinin düğmesiyle aynı yerde
 * belirir. Tek başına açılan uyarı, ACİL DURDUR ve sürüşe dayanan sorunun kendiliğinden kapanması beklemez. Yanıt hemen verilir; pencere basıştan
 * sonra kısa süre yerinde kalır (`useHeldAfterPress`), çift dokunuşun ikincisi alttaki ekrana düşmez.
 * MENÜ / PANEL ALTINDA KALMAZ (BG3, BG95): RN-web Modal'ı body'ye TAKILDIĞI anda eklenir ve hepsi aynı z-index'tedir → sonra takılan üstte
 * kalır. Kart bu yüzden yalnız SORU VARKEN ve her soru için yeniden (`key`) takılır; kökte hazır bekletilirse açık menünün arkasında kalır.
 * TEHLİKELİ (TG 3): geri alınamaz işte onay düğmesi kırmızıdır; İptal her soruda onayla eşit boydadır. Görünüş tasarım s. 18: başlıkta simge
 * (silmede çöp kutusu, öteki geri alınamaz işte uyarı üçgeni), dipte düğmeler sağda, telefonda yarı yarıya.
 * ⚠️ ACİL DURDUR bu pencerenin ALTINDA KALMAZ: web'de kayan ACİL DURDUR `document.body` portalıyla her RN-web Modal'ının üstündedir
 * (`TopLayer.web.tsx`, D1.E05 · İG-6.6) ve pencere açıkken gizlenmez; telefon uygulamasında pencere kendi çubuğunu çizer
 * (`ModalEmergencyStop`, GK6 YENİ-A10). STOP hiçbir pencereye bağlanmaz (Ö.4-Y8).
 * Sağlayıcı sökülürse bekleyen sorular "vazgeç" (false) ile çözülür — askıda söz kalmaz.
 * TANITIM (INC-A-69 (1)): tanıtım açılıp kapanınca bekleyen ONAYLAR "vazgeç" ile kapanır (örnek ekranın sorusu gerçek ekranda yanıtlanmaz;
 * ağ tarafındaki kesin karar `platformConfirm`'dedir). UYARILAR kalır: okunmamış bir durdurma uyarısı kaybolmaz.
 * KISA EKRAN (YH-B1 kapı bulgusu, test_modal_scrollable_gate): kart ortak `ScrollableModalCard` — başlık ve eylem satırı
 * SABİT, gövde kaydırılır; uzun metinde / yatay telefonda Vazgeç / Onay ekran dışına itilmez. Perde dokunuşu KAPATMAZ (onay
 * kazara verilmez / geçilmez); Esc / geri tuşu = Vazgeç.
 */
import { ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { StyleSheet, Text, View } from "react-native";
import { CircleQuestionMark, Info, Trash2, TriangleAlert } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { registerOwnStop } from "@/components/ui/ownStops";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesignStyles } from "@/hooks/useDesign";
import { useHeldAfterPress } from "@/hooks/useTapGuard";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { useLiveData } from "@/context/LiveDataContext";
import { OnayIstegi, setOnayIsleyici, setSeansSorusuKapatici } from "@/services/okBridge";
import { tanitimGecidiNesli, tanitimGecidiniDinle } from "@/services/tourGateway";

/** Az önce açılan sorunun ve bir öncekinin yerine geçen pencerenin basış almadığı süre. */
const SWAP_GUARD_MS = 400;
/** Saat geriye alınırsa fark eksi olur: pencere kilitli kalmasın. */
const justNow = (at: number) => { const since = Date.now() - at; return since >= 0 && since < SWAP_GUARD_MS; };

interface Bekleyen extends OnayIstegi {
  id: number;
  /** Sorulduğu andaki tanıtım nesli. */
  nesil: number;
  coz: (deger: boolean) => void;
}

/** Süren sürüşe dayanan sorunun dayanağı kalktı mı; ölçüt soruyu soran kapınınkiyle aynıdır (`useTeardownGuard`: GERÇEK görüntü). */
function DriveWatch({ onEnded }: { onEnded: () => void }) {
  const { snapshot: shown, gercekSnapshot, donanimBelirsiz } = useLiveData();
  const snapshot = gercekSnapshot ?? shown;
  const latched = snapshot.estopMandali?.aktif === true;
  const [latchedWhenAsked] = useState(latched);
  const driving = snapshot.activeTreatment?.isActive === true || donanimBelirsiz === true || (snapshot.coils ?? []).some((c) => c?.running);
  const ended = !driving || (latched && !latchedWhenAsked);
  useEffect(() => { if (ended) onEnded(); }, [ended, onEnded]);
  return null;
}

export function ApprovalDialogProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [kuyruk, setKuyruk] = useState<Bekleyen[]>([]);
  const kuyrukRef = useRef<Bekleyen[]>([]);
  kuyrukRef.current = kuyruk;
  const sayac = useRef(0);

  const ac = useCallback(
    (istek: OnayIstegi) =>
      new Promise<boolean>((coz) => {
        sayac.current += 1;
        const id = sayac.current;
        const nesil = tanitimGecidiNesli();
        setKuyruk((k) => [...k, { ...istek, id, nesil, coz }]);
      }),
    [],
  );

  /** Süren sürüşe dayanan bütün sorular (sırada bekleyenler dahil) vazgeçilmiş sayılır. */
  const dropDriveQuestions = useCallback(() => {
    for (const b of kuyrukRef.current) if (b.seansaBagli) b.coz(false);
    setKuyruk((k) => k.filter((b) => !b.seansaBagli));
  }, []);

  useEffect(() => {
    const birak = [setOnayIsleyici(ac), setSeansSorusuKapatici(dropDriveQuestions)];
    return () => {
      birak.forEach((f) => f());
      for (const b of kuyrukRef.current) b.coz(false);
    };
  }, [ac, dropDriveQuestions]);

  const nesil = useSyncExternalStore(tanitimGecidiniDinle, tanitimGecidiNesli, tanitimGecidiNesli);
  useEffect(() => {
    const eski = kuyruk.filter((b) => b.tur === "onay" && b.nesil !== nesil);
    if (eski.length === 0) return;
    for (const b of eski) b.coz(false);
    setKuyruk((k) => k.filter((b) => !eski.includes(b)));
  }, [kuyruk, nesil]);

  const ust = kuyruk.find((b) => b.guvenlik) ?? kuyruk[0];
  const shownId = ust?.id;
  const asks = ust?.tur === "onay";
  const lastLeftAt = useRef(-Infinity);
  const swappedInAt = useRef(-Infinity);
  // Soru her zaman bekler. Önceki pencere az önce kalktıysa (sıradaki istek, öne çıkan uyarı, yanıtın hemen ardından gelen soru) bu pencere onun yerine geçmiştir.
  useLayoutEffect(() => {
    if (shownId === undefined) return undefined;
    swappedInAt.current = asks || justNow(lastLeftAt.current) ? Date.now() : -Infinity;
    return () => { lastLeftAt.current = Date.now(); };
  }, [shownId, asks]);
  /** Kullanıcının yanıtı: düğmeler, Esc, geri tuşu. */
  const kapat = (istek: Bekleyen, deger: boolean, ikinci?: () => void) => {
    if (justNow(swappedInAt.current)) return;
    ikinci?.();
    istek.coz(deger);
    setKuyruk((k) => k.filter((b) => b.id !== istek.id));
  };
  const shown = useHeldAfterPress(ust ?? null);
  const uyari = shown?.tur === "uyari";
  // Kısa ileti sorunun düğmelerini örtmesin: çok kısa pencerede «Sil» 3–4 sn görünmüyor, dokunuş yine ona gidiyordu.
  const answers = useRef<View>(null);
  const open = shown !== null;
  useEffect(() => (open ? registerOwnStop(answers) : undefined), [open]);
  const deletes = shown?.tehlikeli === true && shown.onayEtiketi === t("ortak.sil");

  return (
    <>
      {children}
      {kuyruk.some((b) => b.seansaBagli) ? <DriveWatch onEnded={dropDriveQuestions} /> : null}
      {shown ? (
        <ScrollableModalCard
          key={shown.id}
          visible={ust !== undefined}
          onRequestClose={() => kapat(shown, uyari)}
          testID="onay-penceresi-kart"
          header={
            <View style={s.header} accessibilityRole="alert" testID="onay-penceresi">
              {tintIcon(deletes ? <Trash2 /> : shown.tehlikeli ? <TriangleAlert /> : uyari ? <Info /> : <CircleQuestionMark />, shown.tehlikeli ? colors.dangerText : colors.accent, s.icon.width)}
              <Text style={s.title} testID="onay-penceresi-baslik">{shown.baslik}</Text>
            </View>
          }
          footer={
            <View ref={answers} style={s.actions}>
              {uyari ? null : (
                <View style={s.action}>
                  <Button label={shown.vazgecEtiketi ?? t("ortak.iptal")} variant="secondary" size="lg" block onPress={() => kapat(shown, false)} testID="onay-penceresi-vazgec" />
                </View>
              )}
              {shown.ikinci ? (
                <View style={s.action}>
                  <Button label={shown.ikinci.etiket} variant="secondary" size="lg" block onPress={() => kapat(shown, false, shown.ikinci?.sec)} testID="onay-penceresi-ikinci" />
                </View>
              ) : null}
              <View style={s.action}>
                <Button
                  label={uyari ? t("ortak.kapat") : shown.onayEtiketi || t("ortak.onayla")}
                  icon={deletes ? <Trash2 /> : undefined}
                  variant={shown.tehlikeli ? "danger" : "primary"}
                  size="lg"
                  block
                  onPress={() => kapat(shown, true)}
                  testID="onay-penceresi-onay"
                />
              </View>
            </View>
          }
        >
          {shown.govde ? <Text style={s.text} testID="onay-penceresi-govde">{shown.govde}</Text> : null}
        </ScrollableModalCard>
      ) : null}
    </>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    icon: { width: d.control.icon + 7 },
    title: { flex: 1, color: colors.text, fontSize: d.type.section, fontWeight: "700" },
    text: { color: colors.text, fontSize: d.type.body, lineHeight: Math.round(d.type.body * 1.45) },
    // Telefonda üç düğme («Rapor hazır») tek satıra sığmaz: asıl eylem kendi satırında, en üstte. Bölünen satır düğmenin en dar hâlinden
    // (`Button` › `dismiss`) küçük olursa düğmeler üst üste biner (2.4.5 #24).
    actions: { flexDirection: "row", flexWrap: d.phone ? "wrap-reverse" : "nowrap", justifyContent: "flex-end", gap: d.space.md },
    action: d.phone ? { flexGrow: 1, flexBasis: d.control.main * 2 + d.space.lg } : { minWidth: 136, maxWidth: "60%" },
  });
