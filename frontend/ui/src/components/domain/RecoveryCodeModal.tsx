// Author: mertaygn, cglrgrkn
/**
 * KURTARMA KODU PENCERESİ — GY-B1 / GY-B2 (Y337 · istem 61 5b).
 *
 * B1: bant eskiden yalnız `KURTARMA-KODU.txt` YOLUNU söylüyordu (ProgramData gizli klasör). Kod artık bu pencerede GÖSTERİLİR — yalnız
 *   cihazın KENDİ ekranında (sunucu `/api/system/recovery-code` yalnız loopback'e verir; LAN / telefon / tünel 403) — ve buradan
 *   "Yazdır" (tarayıcı baskı penceresi, yalnız kod + talimat), "PDF olarak kaydet" (kullanıcının `PEMF Vet\Raporlar` klasörü) ya da
 *   "USB'ye kaydet" (takılı çıkarılabilir sürücü) ile makine dışına alınır. Kod YALNIZ pencere açıkken bellekte durur; kapanınca silinir.
 * B2: "Kaydettim" artık yalnız beyan DEĞİL — sunucunun RASTGELE seçtiği bir grubu (5 karakter) yeniden yazdırır; yanlışsa bant KALIR
 *   ve yeni grup sorulur (sunucu 10 dakikada 5 yanlışta kilitler).
 */
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, type TextStyle, View } from "react-native";
import { Check, FileText, KeyRound, Printer, Usb } from "lucide-react-native";

import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { ModalActions, ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { TextField } from "@/components/ui/TextField";
import { useDesignStyles } from "@/hooks/useDesign";
import { useCloseDialogOnDrive } from "@/hooks/useCloseDialogOnDrive";
import { activeProfile } from "@/services/activeProfile";
import { apiGet, apiPost } from "@/services/apiClient";
import { kurtarmaKodunuYazdir } from "@/utils/recoveryPrint";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { useTranslation } from "react-i18next";

export type KurtarmaKipi = "goster" | "dogrula";

interface KodYaniti {
  kod?: string | null;
  usbSuruculeri?: string[];
}

export function RecoveryCodeModal({ kip, onKapat, onKaydettim, onDogrulandi, dosyaYolu }: {
  kip: KurtarmaKipi | null;
  onKapat: () => void;
  /** Kodun gösterildiği pencerede «Kaydettim» → doğrulama sorusu. */
  onKaydettim?: () => void;
  onDogrulandi: () => void;
  /** UX-066: kodun bu bilgisayardaki dosyası — bantta değil, yalnız "Göster" penceresinde. */
  dosyaYolu?: string;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [kod, setKod] = useState<KodYaniti | null>(null);
  const [grup, setGrup] = useState<number | null>(null);
  const [deger, setDeger] = useState("");
  const [ileti, setIleti] = useState<string | null>(null);
  const [kaydedildi, setKaydedildi] = useState(false);
  const [mesgul, setMesgul] = useState(false);

  const soruAl = useCallback(async () => {
    setDeger("");
    const r = await apiGet<{ grup?: number } | null>("/system/recovery-challenge", null, { silent: true });
    setGrup(r?.grup ?? null);
    if (!r?.grup) setIleti(t("bant.kurtarma.soruAlinamadi"));
  }, [t]);

  useEffect(() => {
    setKod(null); setGrup(null); setDeger(""); setIleti(null); setKaydedildi(false);
    if (kip === "goster") {
      void (async () => {
        const r = await apiGet<KodYaniti | null>("/system/recovery-code", null, { silent: true });
        if (r?.kod) setKod(r); else setIleti(t("bant.kurtarma.kodAlinamadi"));
      })();
    } else if (kip === "dogrula") {
      void soruAl();
    }
  }, [kip, soruAl, t]);

  const kapat = useCallback(() => { setKod(null); onKapat(); }, [onKapat]);
  const cizilir = useCloseDialogOnDrive(kip !== null, kapat); // DA-35 (K-d53)

  const kaydet = useCallback(async (hedef: string) => {
    setMesgul(true);
    let ret: string | undefined;
    const r = await apiPost<{ yol?: string } | null>("/system/recovery-code/kaydet", { hedef }, null,
      { silent: true, onHttpError: (_s, d) => { ret = d; } });
    setMesgul(false);
    setKaydedildi(!!r?.yol);
    setIleti(r?.yol ? t("bant.kurtarma.kaydedildi", { yol: r.yol }) : (ret || t("bant.kurtarma.kaydedilemedi")));
  }, [t]);

  const dogrula = useCallback(async () => {
    setMesgul(true);
    let ret: string | undefined;
    const r = await apiPost<{ status?: string } | null>("/system/recovery-ack", { grup, deger }, null,
      { silent: true, onHttpError: (_s, d) => { ret = d; } });
    setMesgul(false);
    if (r?.status === "success") { onDogrulandi(); return; }
    setIleti(ret || t("bant.kurtarma.eslesmedi"));
    await soruAl(); // yanlış denemede soru TÜKENİR → yeni grup
  }, [grup, deger, onDogrulandi, soruAl, t]);

  const talimat = t("bant.kurtarma.talimat");
  const usb = kod?.usbSuruculeri ?? [];
  return (
    <ScrollableModalCard visible={cizilir} onRequestClose={kapat} icon={<KeyRound />} testID="kurtarma-penceresi"
      title={kip === "dogrula" ? t("bant.kurtarma.dogrulaBaslik") : t("bant.kurtarma.gosterBaslik")}
      footer={(
        <ModalActions>
          <Button label={t("bant.kurtarma.kapat")} variant="secondary" size="lg" onPress={kapat} />
          {kip === "goster" && onKaydettim ? (
            <Button label={t("bant.kurtarma.kaydettim")} accessibilityLabel={t("bant.kurtarma.onayEtiketi")} icon={<Check />} onPress={onKaydettim} />
          ) : null}
          {kip === "dogrula" && grup ? (
            <Button label={t("bant.kurtarma.dogrula")} icon={<Check />} disabled={mesgul || deger.trim().length < 5} onPress={() => void dogrula()} />
          ) : null}
        </ModalActions>
      )}>
      {kip === "goster" && kod?.kod ? (
        <>
          <Text style={s.kod} selectable accessibilityLabel={t("bant.kurtarma.pencereBaslik")} testID="kurtarma-kodu">
            {halves(kod.kod).map((part) => <Text key={part} style={HALF}>{part}</Text>)}
          </Text>
          <Text style={s.not}>{talimat}</Text>
          {/* İki ayrı sır: kod otomatik yedeklerin zarfını açar, Ayarlar'dan alınan dosya yalnız kendi parolasıyla açılır (`data_export`). Ev sahibinde o
              yedek yok, sözü de edilmez. */}
          {activeProfile() === "pet_owner" ? null : <Text style={s.not}>{t("bant.kurtarma.parolaliYedek")}</Text>}
          {dosyaYolu ? <Text style={s.not} selectable>{t("bant.kurtarma.dosyaYolu", { yol: dosyaYolu })}</Text> : null}
          <View style={s.satir}>
            <Button label={t("bant.kurtarma.yazdir")} icon={<Printer />} variant="secondary" grow
              onPress={() => kurtarmaKodunuYazdir(String(kod.kod), t("bant.kurtarma.pencereBaslik"), talimat)} />
            <Button label={t("bant.kurtarma.pdfKaydet")} icon={<FileText />} variant="secondary" grow disabled={mesgul} onPress={() => void kaydet("raporlar")} />
            {usb.map((s) => (
              <Button key={s} label={t("bant.kurtarma.usbKaydet", { surucu: s })} icon={<Usb />} variant="secondary" grow disabled={mesgul}
                onPress={() => void kaydet(s)} />
            ))}
          </View>
          {usb.length ? null : <Text style={s.not}>{t("bant.kurtarma.usbYok")}</Text>}
        </>
      ) : null}
      {kip === "dogrula" && grup ? (
        <TextField label={t("bant.kurtarma.dogrulaSoru", { grup })} value={deger} onChangeText={setDeger} autoCapitalize="characters"
          autoCorrect={false} maxLength={7} />
      ) : null}
      {ileti ? <Notice text={ileti} tone={kaydedildi ? "good" : "warn"} /> : null}
    </ScrollableModalCard>
  );
}

/** Kod tek yazıdır (tek seferde seçilir), satırı yalnız ortadan kırılır: dar pencerede 3 + 3 grup alt alta iner, son grup tek başına kalmaz
 *  (kâğıda yazarken atlanıyordu, göz R1-22). Kod yalnız bilgisayar ekranında gösterilir → tarayıcı kuralı yeter. */
const HALF = { whiteSpace: "nowrap" } as unknown as TextStyle;
function halves(code: string): string[] {
  const groups = code.split("-");
  if (groups.length < 2) return [code];
  const half = Math.ceil(groups.length / 2);
  return [`${groups.slice(0, half).join("-")}-`, groups.slice(half).join("-")];
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    kod: {
      color: colors.text, fontSize: d.type.section, fontWeight: "600", fontFamily: "monospace", letterSpacing: 1, textAlign: "center",
      backgroundColor: colors.background, borderWidth: 1, borderColor: colors.controlLine, borderRadius: radius.control, padding: d.space.md,
    },
    not: { color: colors.textSecondary, fontSize: d.type.body },
    satir: { flexDirection: "row", flexWrap: "wrap", gap: d.space.sm },
  });
