// Author: mertaygn, cglrgrkn
/**
 * YEDEK PAROLASI DİYALOĞU (2026-08-09 denetimi, Tier 1).
 *
 * ARIZA: parola `window.prompt` ile TEK KEZ soruluyordu.
 *   • Yazım hatası fark edilmiyordu → dosya KALICI OLARAK açılamaz hâle geliyor ve bu, ancak
 *     yedeğe ihtiyaç duyulan gün (eski makine ölmüş, geri dönüş yok) anlaşılıyordu.
 *   • Asgari politika yoktu → tek karakterlik parola kabul ediliyordu; oysa bu dosya kliniğin
 *     TÜM hasta geçmişini taşır ve kopyası off-site'a gider, oradaki tek koruma paroladır.
 *   • `window.prompt` parolayı DÜZ METİN gösterir ve mobil/native'de hiç çalışmaz.
 *
 * Kural `MIN_PAROLA`da tek yerde; backend AYNI kuralı `maintenance/data_export.parola_gecerli_mi`
 * ile ayrıca uygular (istemci kontrolü kolaylıktır, kapı sunucudadır).
 */
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Archive, Check, Eye, EyeOff, Lock } from "lucide-react-native";

import { Button } from "@/components/ui/Button";
import { ModalActions, ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { TextField } from "@/components/ui/TextField";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { useTranslation } from "react-i18next";

/** Backend `maintenance/data_export.MIN_PAROLA` ile AYNI olmalı. */
export const MIN_PAROLA = 12;

export type ParolaKipi = "olustur" | "gir";

export function BackupPassphraseDialog({
  visible, kip, onCancel, onSubmit,
}: {
  visible: boolean;
  /** "olustur" → iki kez sorulur (yazım hatası yedeği kurtarılamaz kılar); "gir" → tek alan. */
  kip: ParolaKipi;
  onCancel: () => void;
  onSubmit: (parola: string) => void;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [gizli, setGizli] = useState(true);

  useEffect(() => {
    if (visible) { setP1(""); setP2(""); setGizli(true); }
  }, [visible]);

  const olustur = kip === "olustur";
  const kisa = olustur && p1.length > 0 && p1.length < MIN_PAROLA;
  const uyusmuyor = olustur && p2.length > 0 && p1 !== p2;
  const gecerli = olustur
    ? p1.length >= MIN_PAROLA && p1 === p2
    : p1.length > 0;

  const goster = (
    <Button variant="link" icon={gizli ? <Eye /> : <EyeOff />} label={gizli ? t("ayarlar.yedekParola.goster") : t("ayarlar.yedekParola.gizle")} onPress={() => setGizli((g) => !g)} />
  );
  return (
    <ScrollableModalCard
      visible={visible}
      onRequestClose={onCancel}
      title={olustur ? t("ayarlar.yedekParola.belirleBaslik") : t("ayarlar.yedekParola.girBaslik")}
      icon={<Lock />}
      testID="yedek-parola"
      footer={(
        <ModalActions>
          <Button variant="secondary" size="lg" label={t("ortak.vazgec")} onPress={onCancel} />
          <Button size="lg" icon={olustur ? <Archive /> : <Check />} label={olustur ? t("ayarlar.yedekParola.olustur") : t("ayarlar.yedekParola.devam")}
            accessibilityLabel={olustur ? t("ayarlar.yedekParola.olusturEtiketi") : t("ayarlar.yedekParola.devamEtiketi")} disabled={!gecerli} onPress={() => onSubmit(p1)} />
        </ModalActions>
      )}
    >
      <Text style={s.note}>{olustur ? t("ayarlar.yedekParola.belirleAciklama", { min: MIN_PAROLA }) : t("ayarlar.yedekParola.girAciklama")}</Text>
      <TextField label={olustur ? t("ayarlar.yedekParola.parolaEnAzYer", { min: MIN_PAROLA }) : t("ayarlar.yedekParola.parolaYer")}
        accessibilityLabel={t("ayarlar.yedekParola.parolaEtiketi")} icon={<Lock />} value={p1} onChangeText={setP1}
        error={kisa ? t("ayarlar.yedekParola.enAz", { min: MIN_PAROLA }) : undefined} secureTextEntry={gizli} autoCapitalize="none" autoCorrect={false} />
      {olustur ? (
        <TextField label={t("ayarlar.yedekParola.tekrarYer")} accessibilityLabel={t("ayarlar.yedekParola.tekrarEtiketi")} icon={<Lock />} value={p2} onChangeText={setP2}
          error={uyusmuyor ? t("ayarlar.yedekParola.uyusmuyor") : undefined} secureTextEntry={gizli} autoCapitalize="none" autoCorrect={false} />
      ) : null}
      <View style={s.show}>
        <Button variant="link" icon={gizli ? <Eye /> : <EyeOff />} label={gizli ? t("ayarlar.yedekParola.goster") : t("ayarlar.yedekParola.gizle")} onPress={() => setGizli((g) => !g)} />
      </View>
    </ScrollableModalCard>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    note: { color: colors.text, fontSize: d.type.body },
    show: { alignItems: "flex-start" },
  });
