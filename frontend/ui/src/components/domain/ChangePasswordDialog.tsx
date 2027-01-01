// Author: mertaygn, cglrgrkn
/**
 * Şifre değiştirme penceresi (2.4.5 #39): Ayarlar › Hesap, bilgisayar ve telefon. Mevcut şifre sunucuda gerçekten sınanır
 * (`services/accountSecurity`). Üç kutu dolana dek ve yeni şifre eskisinin aynısıyken düğme kapalıdır (yedek parolası penceresiyle aynı); dolunca kurala uymayan kutunun nedeni
 * altında yazar. Yeni şifre eskisinin aynısıysa bu, yazarken söylenir: kurallar yeşil yanınca aynı şifre yeni sanılıyordu (göz R1-20, R2-28).
 */
import { useRef, useState } from "react";
import type { TextInput } from "react-native";
import { Check, Eye, EyeOff, KeyRound, Lock } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { PasswordRules } from "@/components/domain/PasswordRules";
import { Button } from "@/components/ui/Button";
import { InfoLine } from "@/components/ui/InfoLine";
import { Notice } from "@/components/ui/Notice";
import { ModalActions, ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/ToastProvider";
import { closeAfterTapGuard } from "@/hooks/useTapGuard";
import { changePassword } from "@/services/accountSecurity";
import { hasEdgeSpace, isPasswordValid } from "@/services/authApi";
import { useAcikForm } from "@/tutorial/openForm";

type Field = "current" | "next" | "repeat";

export function ChangePasswordDialog({ email, onClose }: { email: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [values, setValues] = useState<Record<Field, string>>({ current: "", next: "", repeat: "" });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [failure, setFailure] = useState("");
  const [visible, setVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const nextRef = useRef<TextInput>(null);
  const repeatRef = useRef<TextInput>(null);
  /** Klavyenin "Git" tuşu pasif düğmeyi atlar; ikinci istek gitmesin. */
  const sending = useRef(false);
  useAcikForm(true);
  const empty = !values.current || !values.next || !values.repeat;
  const same = !!values.next && values.next === values.current;

  const submit = async () => {
    if (sending.current) return;
    const missing: Partial<Record<Field, string>> = {};
    if (!values.current) missing.current = t("hesap.sifre.hata.mevcutYaz");
    if (hasEdgeSpace(values.next)) missing.next = t("giris.hata.sifreBosluk");
    else if (!isPasswordValid(values.next)) missing.next = t("giris.hata.sifreKurallari");
    else if (values.next === values.current) missing.next = t("hesap.sifre.hata.ayniSifre");
    if (!values.repeat) missing.repeat = t("giris.hata.sifreTekrarYaz");
    else if (values.repeat !== values.next) missing.repeat = t("giris.hata.sifrelerEslesmiyor");
    setErrors(missing);
    setFailure("");
    if (Object.keys(missing).length > 0) return;
    const pressedAt = Date.now();
    sending.current = true;
    setSaving(true);
    const r = await changePassword(email, values.current, values.next);
    sending.current = false;
    if (r.ok) {
      showToast(t("hesap.sifre.degisti"), "success");
      closeAfterTapGuard(pressedAt, onClose); // çift basışın ikincisi altındaki satıra düşmesin
      return;
    }
    setSaving(false);
    if (r.field) setErrors({ [r.field]: r.error });
    else setFailure(r.error);
  };

  const field = (name: Field, label: string, extra: Partial<Parameters<typeof TextField>[0]>) => (
    <TextField
      label={label}
      icon={<Lock />}
      value={values[name]}
      onChangeText={(v) => { setValues((o) => ({ ...o, [name]: v })); setErrors({}); setFailure(""); }}
      error={errors[name]}
      editable={!saving}
      secureTextEntry={!visible}
      ownReveal
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete={name === "current" ? "current-password" : "new-password"}
      textContentType={name === "current" ? "password" : "newPassword"}
      testID={`sifre-${name}`}
      {...extra}
    />
  );

  return (
    <ScrollableModalCard
      visible
      onRequestClose={() => { if (!saving) onClose(); }}
      title={t("hesap.sifre.baslik")}
      icon={<KeyRound />}
      align="auto"
      testID="sifre-penceresi"
      footer={(
        <ModalActions>
          <Button variant="secondary" size="lg" label={t("ortak.vazgec")} onPress={onClose} disabled={saving} testID="sifre-vazgec" />
          <Button size="lg" icon={<Check />} label={t("hesap.sifre.degistir")} onPress={() => void submit()} disabled={empty || same} loading={saving} testID="sifre-kaydet" />
        </ModalActions>
      )}
    >
      {field("current", t("hesap.sifre.mevcut"), { autoFocus: true, returnKeyType: "next", blurOnSubmit: false, onSubmitEditing: () => nextRef.current?.focus() })}
      {field("next", t("hesap.sifre.yeni"), { error: errors.next ?? (same ? t("hesap.sifre.hata.ayniSifre") : undefined), inputRef: nextRef, returnKeyType: "next", blurOnSubmit: false, onSubmitEditing: () => repeatRef.current?.focus() })}
      <PasswordRules password={values.next} />
      {field("repeat", t("hesap.sifre.yeniTekrar"), { inputRef: repeatRef, returnKeyType: "go", onSubmitEditing: () => void submit() })}
      <Button variant="link" size="sm" icon={visible ? <EyeOff /> : <Eye />} label={visible ? t("hesap.sifre.gizle") : t("hesap.sifre.goster")} onPress={() => setVisible((v) => !v)} />
      <InfoLine text={t("hesap.sifre.digerCihazlar")} />
      {failure ? <Notice tone="danger" text={failure} live="assertive" testID="sifre-hata" /> : null}
    </ScrollableModalCard>
  );
}
