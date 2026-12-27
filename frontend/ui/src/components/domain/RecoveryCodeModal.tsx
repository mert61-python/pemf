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
import { Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";

import { Card } from "@/components/ui/Card";
import { useSurusteKapananPencere } from "@/hooks/useSurusteKapananPencere";
import { apiGet, apiPost } from "@/services/apiClient";
import { kurtarmaKodunuYazdir } from "@/utils/kurtarmaBaski";
import { colors, radius, rf, rs, spacing, touch } from "@/theme/tokens";
import { useTranslation } from "react-i18next";

export type KurtarmaKipi = "goster" | "dogrula";

interface KodYaniti {
  kod?: string | null;
  usbSuruculeri?: string[];
}

export function RecoveryCodeModal({ kip, onKapat, onDogrulandi, dosyaYolu }: {
  kip: KurtarmaKipi | null;
  onKapat: () => void;
  onDogrulandi: () => void;
  /** UX-066: kodun bu bilgisayardaki dosyası — bantta değil, yalnız "Göster" penceresinde. */
  dosyaYolu?: string;
}) {
  const { t } = useTranslation();
  const [kod, setKod] = useState<KodYaniti | null>(null);
  const [grup, setGrup] = useState<number | null>(null);
  const [deger, setDeger] = useState("");
  const [ileti, setIleti] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);

  const soruAl = useCallback(async () => {
    setDeger("");
    const r = await apiGet<{ grup?: number } | null>("/system/recovery-challenge", null, { silent: true });
    setGrup(r?.grup ?? null);
    if (!r?.grup) setIleti(t("bant.kurtarma.soruAlinamadi"));
  }, [t]);

  useEffect(() => {
    setKod(null); setGrup(null); setDeger(""); setIleti(null);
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
  const cizilir = useSurusteKapananPencere(kip !== null, kapat); // DA-35 (K-d53)

  const kaydet = useCallback(async (hedef: string) => {
    setMesgul(true);
    let ret: string | undefined;
    const r = await apiPost<{ yol?: string } | null>("/system/recovery-code/kaydet", { hedef }, null,
      { silent: true, onHttpError: (_s, d) => { ret = d; } });
    setMesgul(false);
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
  return (
    <Modal visible={cizilir} transparent animationType="fade" onRequestClose={kapat}>
      <View style={styles.perde}>
        <Card style={styles.kart}>
          <ScrollView contentContainerStyle={styles.govde} keyboardShouldPersistTaps="handled">
            <Text style={styles.baslik}>
              {kip === "dogrula" ? t("bant.kurtarma.dogrulaBaslik") : t("bant.kurtarma.pencereBaslik")}
            </Text>
            {kip === "goster" && kod?.kod ? (
              <>
                <Text style={styles.kod} selectable accessibilityLabel={t("bant.kurtarma.pencereBaslik")}>{kod.kod}</Text>
                <Text style={styles.not}>{talimat}</Text>
                {dosyaYolu ? <Text style={styles.not} selectable>{t("bant.kurtarma.dosyaYolu", { yol: dosyaYolu })}</Text> : null}
                <View style={styles.satirBtn}>
                  <TouchableOpacity style={styles.ikincil} accessibilityRole="button" accessibilityLabel={t("bant.kurtarma.yazdir")}
                    onPress={() => kurtarmaKodunuYazdir(String(kod.kod), t("bant.kurtarma.pencereBaslik"), talimat)}>
                    <Text style={styles.ikincilText}>{t("bant.kurtarma.yazdir")}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.ikincil} disabled={mesgul} accessibilityRole="button"
                    accessibilityLabel={t("bant.kurtarma.pdfKaydet")} onPress={() => void kaydet("raporlar")}>
                    <Text style={styles.ikincilText}>{t("bant.kurtarma.pdfKaydet")}</Text>
                  </TouchableOpacity>
                </View>
                {kod.usbSuruculeri?.length ? (
                  <View style={styles.satirBtn}>
                    {kod.usbSuruculeri.map((s) => (
                      <TouchableOpacity key={s} style={styles.ikincil} disabled={mesgul} accessibilityRole="button"
                        accessibilityLabel={t("bant.kurtarma.usbKaydet", { surucu: s })} onPress={() => void kaydet(s)}>
                        <Text style={styles.ikincilText}>{t("bant.kurtarma.usbKaydet", { surucu: s })}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : (
                  <Text style={styles.not}>{t("bant.kurtarma.usbYok")}</Text>
                )}
              </>
            ) : null}
            {kip === "dogrula" && grup ? (
              <>
                <Text style={styles.not}>{t("bant.kurtarma.dogrulaSoru", { grup })}</Text>
                <TextInput style={styles.giris} value={deger} onChangeText={setDeger} autoCapitalize="characters"
                  autoCorrect={false} maxLength={7} accessibilityLabel={t("bant.kurtarma.dogrulaSoru", { grup })} />
                <TouchableOpacity style={[styles.birincil, (mesgul || deger.trim().length < 5) && styles.pasif]}
                  disabled={mesgul || deger.trim().length < 5} accessibilityRole="button"
                  accessibilityLabel={t("bant.kurtarma.dogrula")} onPress={() => void dogrula()}>
                  <Text style={styles.birincilText}>{t("bant.kurtarma.dogrula")}</Text>
                </TouchableOpacity>
              </>
            ) : null}
            {ileti ? <Text style={styles.ileti} accessibilityRole="alert">{ileti}</Text> : null}
            <TouchableOpacity style={styles.ikincil} onPress={kapat} accessibilityRole="button" accessibilityLabel={t("bant.kurtarma.kapat")}>
              <Text style={styles.ikincilText}>{t("bant.kurtarma.kapat")}</Text>
            </TouchableOpacity>
          </ScrollView>
        </Card>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  perde: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", padding: spacing.md },
  kart: { width: "100%", maxWidth: rs(480), maxHeight: "92%" },
  govde: { gap: spacing.sm },
  baslik: { color: colors.text, fontSize: rf(16), fontWeight: "800" },
  kod: { color: colors.text, fontSize: rf(20), fontWeight: "800", fontFamily: "monospace", letterSpacing: 1,
         backgroundColor: colors.bg, borderRadius: radius.md, padding: spacing.sm, textAlign: "center" },
  not: { color: colors.textMuted, fontSize: rf(12), lineHeight: rf(18) },
  ileti: { color: colors.warning, fontSize: rf(12), lineHeight: rf(18) },
  giris: { backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, color: colors.text,
           padding: spacing.sm, fontSize: rf(16), minHeight: touch.min, letterSpacing: 2 },
  satirBtn: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  birincil: { backgroundColor: colors.cyan, borderRadius: radius.md, paddingVertical: rs(11), alignItems: "center",
              minHeight: touch.min, justifyContent: "center" },
  pasif: { opacity: 0.5 },
  birincilText: { color: "#04121F", fontWeight: "800", fontSize: rf(13) },
  ikincil: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingVertical: rs(11),
             paddingHorizontal: spacing.md, minHeight: touch.min, justifyContent: "center", alignItems: "center" },
  ikincilText: { color: colors.textMuted, fontWeight: "700", fontSize: rf(12) },
});
