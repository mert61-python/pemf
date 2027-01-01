// Author: mertaygn, cglrgrkn
/**
 * Hesabı silme penceresi (2.4.5, Y808): Ayarlar › Hesap, bilgisayar ve telefon. Neyin silineceği ve neyin kalacağı şifre yazılmadan önce
 * okunur; silinemeyen durumda (canlıda yok, süren abonelik, borç, internet yok) düğme kapalıdır ve nedeni üstünde yazar.
 * Sıra: şifre → süren seans varsa durdurma onayı → silme → çıkış. Kabindeki kayıtlara dokunulmaz (Y810).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Lock, UserX } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { InfoLine } from "@/components/ui/InfoLine";
import { Notice } from "@/components/ui/Notice";
import { ModalActions, ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/ToastProvider";
import { useAuth } from "@/context/AuthContext";
import { useOperatorOptional } from "@/context/OperatorContext";
import { useDesignStyles } from "@/hooks/useDesign";
import { forgetStudioRecords } from "@/hooks/useStudioBridge";
import { useTeardownGuard } from "@/hooks/useTeardownGuard";
import { deleteAccount, deletionStateText, readDeletionInfo, type DeletionInfo } from "@/services/accountSecurity";
import { forgetOfflineSignIn } from "@/services/desktopSession";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { useAcikForm } from "@/tutorial/openForm";

/** `keptRecords`: kalan kayıtları ve silindikleri iki ekranı söyleyen cümle, profilin sözcükleriyle (Y856): hasta silinince seansları ve analizleri kalır. */
export function DeleteAccountDialog({ email, keptRecords, onClose }: { email: string; keptRecords: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const { hesaplar, hesaptanCik, logout } = useAuth();
  const op = useOperatorOptional();
  const guardTeardown = useTeardownGuard();
  const s = useDesignStyles(createStyles);
  const [info, setInfo] = useState<DeletionInfo | null>(null);
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [failure, setFailure] = useState("");
  const [deleting, setDeleting] = useState(false);
  /** Klavyenin "Git" tuşu pasif düğmeyi atlar; ikinci istek gitmesin. */
  const sending = useRef(false);
  useAcikForm(true);

  const check = useCallback(async () => {
    setInfo(null);
    setInfo(await readDeletionInfo());
  }, []);
  useEffect(() => { void check(); }, [check]);

  const submit = async () => {
    if (sending.current || info?.state !== "ready") return;
    setFailure("");
    setPasswordError(password ? "" : t("giris.hata.sifreGir"));
    if (!password) return;
    sending.current = true;
    setDeleting(true);
    const r = await deleteAccount(email, password, () => guardTeardown(t("hesap.sil.eylemAdi")));
    if (r.deleted) {
      showToast(t("hesap.sil.silindi"), "success");
      forgetStudioRecords(email);
      if (op?.multiUser && op.active) op.lock();
      // Başka açık hesap varsa ona geçilir (geçiş olmazsa çıkış); silinen hesabın başlatıcıdaki kaydı yeni oturumla sildirilir.
      const hopped = (hesaplar?.length ?? 1) > 1 && hesaptanCik ? (await hesaptanCik(email)).ok : false;
      await (hopped ? forgetOfflineSignIn(email) : logout());
      return;
    }
    sending.current = false;
    setDeleting(false);
    if (r.onPassword) setPasswordError(r.error);
    else setFailure(r.error ?? "");
  };

  const ready = info?.state === "ready";
  const items = (title: string, lines: string[]) => (
    <View style={s.group}>
      <Text style={s.heading} accessibilityRole="header">{title}</Text>
      {lines.map((line) => (
        <View key={line} style={s.item}>
          <Text style={s.text} aria-hidden>•</Text>
          <Text style={[s.text, s.itemText]}>{line}</Text>
        </View>
      ))}
    </View>
  );

  return (
    <ScrollableModalCard
      visible
      onRequestClose={() => { if (!deleting) onClose(); }}
      title={t("hesap.sil.baslik")}
      icon={<UserX />}
      tone="danger"
      align="auto"
      testID="hesap-sil-penceresi"
      // `grow`: iki düğme eşit boydadır, silmek vazgeçmekten kolay görünmez.
      footer={(
        <ModalActions>
          <Button variant="secondary" size="lg" grow label={t("ortak.iptal")} onPress={onClose} disabled={deleting} testID="hesap-sil-iptal" />
          <Button variant="danger" size="lg" grow label={t("hesap.sil.onayla")} onPress={() => void submit()} disabled={!ready} loading={deleting} testID="hesap-sil-onayla" />
        </ModalActions>
      )}
    >
      <Notice tone="danger" title={t("hesap.sil.uyari")} text={t("hesap.sil.uyariMetin", { eposta: email })} />
      {items(t("hesap.sil.silinenler"), [
        t("hesap.sil.silinenBilgi"),
        info?.state === "ready" && info.credits > 0 ? t("hesap.sil.silinenJeton", { sayi: info.credits }) : t("hesap.sil.silinenAbonelik"),
        t("hesap.sil.silinenOturum"),
      ])}
      {items(t("hesap.sil.kalanlar"), [
        keptRecords,
        t("hesap.sil.kalanAd"),
        t("hesap.sil.kalanIz"),
        t("hesap.sil.kalanOdeme"),
      ])}
      {info === null ? <InfoLine text={t("hesap.sil.kontrol")} testID="hesap-sil-kontrol" /> : null}
      {info && info.state !== "ready" ? (
        <Notice
          tone="warn"
          text={deletionStateText(info.state)}
          testID="hesap-sil-engel"
          action={info.state === "offline"
            ? <Button variant="secondary" label={t("ortak.hata.yenidenDene")} onPress={() => void check()} testID="hesap-sil-yeniden" />
            : undefined}
        />
      ) : null}
      {ready ? (
        <TextField
          label={t("hesap.sil.sifre")}
          icon={<Lock />}
          value={password}
          onChangeText={(v) => { setPassword(v); setPasswordError(""); setFailure(""); }}
          error={passwordError}
          editable={!deleting}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="done"
          testID="hesap-sil-sifre"
        />
      ) : null}
      {failure ? <Notice tone="danger" text={failure} live="assertive" testID="hesap-sil-hata" /> : null}
    </ScrollableModalCard>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    group: { gap: d.space.xs, marginTop: d.space.sm },
    heading: { color: colors.text, fontSize: d.type.body, fontWeight: "700" },
    item: { flexDirection: "row", gap: d.space.sm },
    text: { color: colors.textSecondary, fontSize: d.type.body },
    itemText: { flex: 1 },
  });
