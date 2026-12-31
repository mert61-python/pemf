// Author: mertaygn, cglrgrkn
/**
 * ObservationNotesModal — seans-sonrası gözlem notu (PyQt observation_notes_dialog).
 * ==================================================================================
 * Seans bitince açılır: 6 hızlı-tepki chip'i + serbest not. "Kaydet" → seansı notuyla
 * birlikte history'ye yazar (/api/session/notes). "Atla" → kaydetmeden kapatır.
 */
import { useState, useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Check, Pencil, UserRound } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { Chip, ChipRow } from "@/components/ui/Chip";
import { Notice } from "@/components/ui/Notice";
import { Section } from "@/components/ui/Panel";
import { ModalActions, ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { TextField } from "@/components/ui/TextField";
import { useDesignStyles } from "@/hooks/useDesign";
import { closeAfterTapGuard } from "@/hooks/useTapGuard";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { apiPost, platformAlert } from "@/services/apiClient";
import { IDENTITY_DB_CODE } from "@/services/apiErrors";
import { OperatorSwitcher } from "@/components/domain/OperatorSwitcher";
import { kimlikDbArizaMi, personTerm } from "@/utils/patientScope";
import { tarihMetni } from "@/utils/dateFormat";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

const REACTIONS = ["Sakinleşti", "Hareket etti", "Uyudu", "Endişeli", "Tepki yok", "Rahatsızlık"];

/** Tepki çipinin GÖRÜNEN adı. ⚠️ `REACTIONS` değeri (TR) gözlem notuna YAZILIR (veri) → DEĞİŞMEZ; yalnız gösterim çevrilir. */
const tepkiEtiketi = (t: TFunction, r: string): string => {
  switch (r) {
    case "Sakinleşti": return t("hasta.gozlem.tepki.sakinlesti");
    case "Hareket etti": return t("hasta.gozlem.tepki.hareketEtti");
    case "Uyudu": return t("hasta.gozlem.tepki.uyudu");
    case "Endişeli": return t("hasta.gozlem.tepki.endiseli");
    case "Tepki yok": return t("hasta.gozlem.tepki.tepkiYok");
    case "Rahatsızlık": return t("hasta.gozlem.tepki.rahatsizlik");
    /* istanbul ignore next -- ULASILAMAZ: yalnız sabit REACTIONS listesiyle çağrılır, her değer bir case ile karşılanır */
    default: return r;
  }
};

export interface ObsSession {
  patientName?: string;
  mode?: string;
  frequency?: number;
  intensity?: number;
  durationMinutes?: number;
  /** Denetim 2. tur [4.1]: SEANS kimliği (ControlScreen her seans başında artırır). Sıfırlama
   *  anahtarı yalnız hasta ADI olunca aynı isimli iki hastada ("Boncuk" klinikte gerçekçi)
   *  A'nın kaydedilmemiş notu B'nin modalında duruyor ve B'nin TIBBİ KAYDINA gidebiliyordu. */
  obsKey?: number;
  /** ⚠️ D1.66 (B-1.2): notun yazılacağı seansın DB kimliği. Gönderilmezse sunucu süreçteki SON seansı hedef alıyordu →
   *  A'nın notu arada başlamış B'nin satırına düşüyordu. Bilinmiyorsa alan gönderilmez (sunucu eski istemci dalı). */
  dbSessionId?: number | null;
}

export function ObservationNotesModal({
  visible, session, onClose, numune = false,
}: {
  visible: boolean;
  session: ObsSession | null;
  onClose: () => void;
  /** ODD K-1 (ODK-B keşfi 18-11): araştırma profili — seans bir NUMUNE üzerinde (petri / fantom). "Hasta tepkisi: Sakinleşti /
   *  Uyudu…" çipleri anlamsız → gösterilmez; başlık ve not alanı numune gözlemi der. Notun gittiği uç / biçim AYNEN. */
  numune?: boolean;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [skipping, setSkipping] = useState(false);
  // ⚠️ Y116 (S-B2B2.1): kayıtlı operatörlü klinikte sunucu kimliksiz notu 428 ile reddeder. Pencere tam ekran örtüdür — üst
  // bardaki operatör çipine ULAŞILAMAZ; bu yüzden 428'de not KORUNUR ve operatör PENCERENİN İÇİNDE seçilir (sonraki "Kaydet"
  // jetonla gider). Boş = istem yok. Kapı: __tests__/ObservationNotesModal.Y116.asksOperator.web.test.tsx
  const [kimlikIstemi, setKimlikIstemi] = useState("");
  const [kimlikDbArizasi, setKimlikDbArizasi] = useState(false);

  const toggle = (r: string) =>
    setSelected((p) => {
      const n = new Set(p);
      if (n.has(r)) n.delete(r);
      else n.add(r);
      return n;
    });

  const reset = () => {
    setSelected(new Set());
    setNotes("");
    setKimlikIstemi("");
  };

  // GÜVENLİK (#48): hedef seans/hasta DEĞİŞİNCE veya sayfa (yeniden) AÇILINCA not+tepkileri SIFIRLA.
  // Aksi halde A hastası için yazılıp kaydedilmemiş not, uzaktan/AI-Pro ile B hastası (farklı hasta)
  // seansı başlayınca modalda kalır → B'nin kaydına YANLIŞ-HASTA notu kontaminasyonu.
  // ⚠️ `visible` DEP DEĞİL (denetim 2026-08-17). Modal, ACİL DURDUR'un üstünü kapatmasın diye
  // herhangi bir bobin `running` raporladığında GİZLENİYOR (`ControlScreen`, koşulsuz render →
  // `visible:false`'da unmount OLMUYOR). Gizlenme "yeni hasta / yeni açılış" DEĞİLDİR; `visible`
  // dep'te olduğu için hekimin yazdığı gözlem notu + seçili tepki chip'leri UYARISIZ siliniyordu.
  // Tetikleyici DIŞSAL: STOP'u kaçırmış bir ESP bobini yeniden bağlanınca `running` yayınlıyor ya
  // da masaüstü istemcisi/ikinci hekim seans başlatıyor. Not hiçbir yere kaydedilmiyordu; donanım
  // durunca modal doğru hasta adıyla ama BOŞ açılıyordu → hekim silindiğini fark etmeyebilir.
  // Modal'ı gizlemek KASITLI ve DOĞRU; kusur gizlenmede de SIFIRLAMA yapılmasıydı. #48'in amacı
  // (A hastasının notu B'ye bulaşmasın) yalnız hasta değişimi + açılış geçişini gerektiriyor:
  //   · gizle→göster: `patientName` değişmez → effect ateşlemez → not KORUNUR,
  //   · açılış: modal kapalıyken `session === null` → dep `undefined→"Rex"` → SIFIRLAR,
  //   · hasta değişimi: dep'te `session?.patientName` DURUYOR → SIFIRLAR.
  // Denetim 2. tur [4.1] (2026-08-20): dep'e SEANS kimliği (obsKey) eklendi. Yalnız isim,
  // AYNI İSİMLİ iki hastada ayırt edemiyordu: modal `running` yüzünden gizliyken (obsSession
  // null'a düşmeden) B'nin seansı bitince setObsSession aynı isimle YENİ nesne atar → isim-dep'i
  // ateşlemez → A'nın notu B'nin modalında kalır ve B'nin tıbbi kaydına gidebilirdi.
  // Aynı seansın gizle→göster'i her iki dep'i de değiştirmez → bulgu-20 koruması aynen sürer.
  useEffect(() => {
    setSelected(new Set());
    setNotes("");
    setKimlikIstemi("");
  }, [session?.obsKey, session?.patientName]);

  const close = () => {
    setSaving(false);
    setSkipping(false);
    reset();
    onClose();
  };

  const save = async () => {
    const pressedAt = Date.now();
    setSaving(true);
    const reactionText = Array.from(selected).join(", ");
    const full = [reactionText, notes.trim()].filter(Boolean).join(" — ");
    // DÜŞÜK fix: apiPost throw ETMEZ (null döner). Eskiden yanıt yutuluyordu → kaydetme başarısız olsa da
    // modal kapanıp gözlem-notu SESSİZCE kayboluyordu. Yanıtı doğrula; başarısızsa modalı AÇIK tut + uyar.
    // ⚠️ SUNUCUNUN GEREKÇESİ YAKALANIR (saha 2026-09-11: "bazen notu kaydedemiyorum").
    // Eski mesaj HER başarısızlıkta "sunucuya ulaşmadı" diyordu — ama istemci bunu BİLEMEZ:
    // sunucu 500 döndüyse istek ULAŞMIŞTIR ve gerekçesi vardır. Yanlış teşhis, operatörü
    // ağ/kablo aramaya gönderiyor ve asıl sebep (disk dolu, DB kilidi, yetki) hiç görünmüyordu.
    // `silent: true` → apiClient'ın kendi pop-up'ı bastırılır; tek ve doğru mesajı biz veririz.
    let sunucuDurumu: number | null = null;
    let sunucuGerekce: string | undefined;
    let sunucuKodu: string | null = null;
    const res = await apiPost<{ status?: string } | null>(
      "/session/notes",
      {
        notes: full,
        patient_name: session?.patientName ?? "",
        mode: session?.mode ?? "Manuel",
        frequency: session?.frequency ?? 0,
        intensity: session?.intensity ?? 0,
        duration_minutes: session?.durationMinutes ?? 0,
        ...(typeof session?.dbSessionId === "number" ? { session_id: session.dbSessionId } : {}),
      },
      null,
      {
        silent: true,
        // ⚠️ Not yazma, KONTROL komutu değil: 8 sn'lik genel bütçe burada dar. Seans
        // bitiminde DB (şifreli SQLite) dakika-ortalamalarını ve sensör tamponunu yazarken
        // kilit tutulabiliyor; not isteği o pencerede beklemek zorunda. Ölçüldü: uç düz-metin
        // DB'de 0,08–0,28 sn, ama şifreli DB + eşzamanlı flush altında daha uzun sürebilir.
        timeoutMs: 30000,
        onHttpError: (status, detail, _govde, error) => { sunucuDurumu = status; sunucuGerekce = detail; sunucuKodu = error.code; },
      }
    );
    if (!res || res.status === "error") {
      setSaving(false);
      // ⚠️ ÜÇ FARKLI DURUM, ÜÇ FARKLI CÜMLE — hepsine "ulaşmadı" demek YANLIŞTI.
      if (sunucuDurumu === 428) {
        // Y116: kimlik gerekli → not DURUR, operatör pencerenin içinde seçilir (aşağıda). Kimlik DB'si okunamıyorsa (Y113)
        // seçici gösterilmez — iletinin kendisi arızayı ve çareyi söyler.
        setKimlikDbArizasi(sunucuKodu === IDENTITY_DB_CODE);
        setKimlikIstemi(sunucuGerekce || t("hasta.gozlem.kimlikIstemi", { secin: personTerm().select, tekil: personTerm().one }));
      } else if (sunucuDurumu !== null) {
        // Sunucu YANIT VERDİ ve reddetti → gerekçesini göster; not GİTMEDİ, modal açık kalır.
        platformAlert(
          t("hasta.gozlem.kaydedilemedi"),
          t("hasta.gozlem.reddedildi", { durum: sunucuDurumu, gerekce: sunucuGerekce || t("hasta.gozlem.gerekceYok") }),
        );
      } else {
        // Hiç yanıt yok (zaman aşımı / bağlantı). ⚠️ Not KAYDEDİLMİŞ DE OLABİLİR: uç aynı
        // seansı GÜNCELLER (idempotent), yani tekrar denemek çift kayıt ÜRETMEZ.
        platformAlert(
          t("hasta.gozlem.yanitYokBaslik"),
          t("hasta.gozlem.yanitYok"),
        );
      }
      return;
    }
    // BG92: pencere hemen kapanınca çift basışın ikincisi altındaki sekmeye düşüyordu ("Daha Fazla" açılıyordu) → düğmeler o ana dek kapalı.
    closeAfterTapGuard(pressedAt, close);
  };

  const skip = () => {
    setSkipping(true);
    closeAfterTapGuard(Date.now(), close);
  };

  return (
    <ScrollableModalCard
      visible={visible}
      onRequestClose={close}
      align="auto"
      icon={<Pencil />}
      title={numune ? t("hasta.gozlem.baslikNumune") : t("hasta.gozlem.baslik")}
      footer={
        <ModalActions>
          <Button variant="secondary" label={t("guncelleme.atla")} onPress={skip} disabled={saving || skipping} />
          <Button icon={<Check />} label={saving ? t("hesap.operator.kaydediliyor") : t("hasta.gozlem.kaydet")} onPress={save} disabled={saving || skipping} />
        </ModalActions>
      }
    >
      <Text style={s.who}>{[session?.patientName, tarihMetni(new Date())].filter(Boolean).join(" · ")}</Text>
      {numune ? null : (
        <Section title={t("hasta.gozlem.hastaTepkisi")}>
          <ChipRow>
            {REACTIONS.map((r) => <Chip key={r} label={tepkiEtiketi(t, r)} active={selected.has(r)} onPress={() => toggle(r)} />)}
          </ChipRow>
        </Section>
      )}
      <TextField
        label={t("hasta.gozlem.notlar")}
        accessibilityLabel={t("hasta.gozlem.notlarEtiketi")}
        value={notes}
        onChangeText={setNotes}
        placeholder={numune ? t("hasta.gozlem.ekGozlemNumune") : t("hasta.gozlem.ekGozlem")}
        multiline
        numberOfLines={3}
      />
      {kimlikIstemi ? (
        <Notice tone="warn" icon={<UserRound />} text={kimlikIstemi}>
          {/* ⚠️ C2-2.2 (Ö.4-Y8): seçicinin PIN penceresi AYRI portaldır; pencere ACİL DURDUR için gizlenince (bobin
              çalışıyor) RN-web dış pencerenin çocuklarını ancak kayma animasyonu bitince söker — o arada PIN penceresi
              ACİL DURDUR'u örtüyordu. Seçici yalnız pencere GÖRÜNÜRKEN çizilir; istem ve not durur. */}
          {kimlikDbArizasi || kimlikDbArizaMi(kimlikIstemi) || !visible ? null : <View style={s.switcher}><OperatorSwitcher /></View>}
        </Notice>
      ) : null}
    </ScrollableModalCard>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    who: { color: colors.textSecondary, fontSize: d.type.body },
    switcher: { paddingTop: d.space.sm },
  });
