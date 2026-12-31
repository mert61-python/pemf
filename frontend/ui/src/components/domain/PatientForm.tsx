// Author: mertaygn, cglrgrkn
/**
 * Hasta / hayvan / örnek formu — görünüşü (tasarım s. 16, 17, 82, 119, 142): kutular alt alta, tür çipleri, yaşın birimi yanında, eksik ya da
 * hatalı kutunun nedeni TAM ALTINDA. Hangi alanların çizileceği, denetim ve kayıt çağırandadır (`PatientScreen`).
 */
import { type ReactNode, type RefObject, useRef } from "react";
import { StyleSheet, Text, type TextInput, View } from "react-native";
import { Check, CircleAlert } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { SpeciesIcon } from "@/components/domain/SpeciesIcon";
import { Button } from "@/components/ui/Button";
import { Chip, ChipRow } from "@/components/ui/Chip";
import { Panel } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { TextField } from "@/components/ui/TextField";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesignStyles } from "@/hooks/useDesign";
import { useLock } from "@/hooks/useLock";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

/** `ad`: form alanı (sunucudaki sütun) · `etiket`: kutunun üstündeki kalıcı etiket ve erişilebilirlik adı. */
export type PatientFieldName = "name" | "species" | "breed" | "age" | "weight" | "owner" | "vet_contact" | "owner_email";
export type AgeUnit = "yil" | "ay";
export interface ChoiceOption { anahtar: string; etiket: string; esler?: string[]; simge?: ReactNode }
export interface PatientField {
  ad: PatientFieldName;
  etiket: string;
  yer: string;
  /** Kutu değil çip satırı; "Diğer" seçilince kutu açılır. */
  secenekler?: ChoiceOption[];
  birim?: string;
  klavye?: "numeric" | "phone-pad" | "email-address";
  eposta?: boolean;
}

/** BG44: kayıt için ad ve tür yeter; öteki kutuların etiketinde "(isteğe bağlı)" yazar. */
export const isRequired = (field: PatientFieldName): boolean => field === "name" || field === "species";

/** UX-115: "İleri" — `i`'den SONRAKİ ilk çizili kutu (çizilmemiş / gizli alan atlanır); yoksa null (son kutu kaydeder). */
export function sonrakiKutu<T>(kutular: (T | null | undefined)[], i: number): T | null {
  for (let j = i + 1; j < kutular.length; j++) {
    const k = kutular[j];
    if (k) return k;
  }
  return null;
}

/** UX-012: kayıtlı tür çip etiketlerinden birine eşitse o çip; değilse (eski serbest metin / "Diğer") "diger"; boşsa seçim yok. */
export function turKipiBul(tur: string, secenekler: ChoiceOption[]): string | null {
  if (!tur.trim()) return null;
  const k = tur.trim().toLocaleLowerCase("tr-TR");
  // INC-E-25 (3) (PUI-4): etiketin İKİ DİLDEKİ eşleri de sayılır — TR'de kaydedilen "Kedi" EN arayüzde "Cat" çipiyle etkin ("Other" değil).
  return secenekler.find((c) => [c.etiket, ...(c.esler ?? [])].some((e) => e.toLocaleLowerCase("tr-TR") === k))?.anahtar ?? "diger";
}

export interface PatientFormProps {
  title: string;
  fields: PatientField[];
  values: Record<PatientFieldName, string>;
  errors: Partial<Record<PatientFieldName, string>>;
  onChange: (field: PatientFieldName, value: string) => void;
  ageUnit: AgeUnit;
  onAgeUnit: (unit: AgeUnit) => void;
  /** Kutusu "Diğer" ile açılmış çip alanı. */
  otherOpen: PatientFieldName | null;
  onOther: (field: PatientFieldName | null) => void;
  inputs: RefObject<Partial<Record<PatientFieldName, TextInput | null>>>;
  saving: boolean;
  submitLabel: string;
  onSubmit: () => void;
  onCancel: () => void;
}

export function PatientForm(p: PatientFormProps) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { fields, values, errors, inputs } = p;
  const optional = t("hasta.form.istegeBagli");
  const locked = useLock()({ permission: "patient.write" }); // form açıkken gelen kilit yazılanları silmez, yalnız kaydettirmez
  /** Çip alanının kutusu bu basışla açılıyor: çizilince imleç içine gelir. */
  const focusOther = useRef<PatientFieldName | null>(null);

  const box = (f: PatientField, i: number, extra?: { label: string; optionalText?: undefined }) => {
    const next = () => sonrakiKutu(fields.map((x) => inputs.current[x.ad]), i);
    const last = i === fields.length - 1;
    return (
      <TextField
        label={f.etiket}
        accessibilityLabel={f.etiket}
        optionalText={isRequired(f.ad) ? undefined : optional}
        error={errors[f.ad]}
        {...extra}
        unit={f.birim}
        inputRef={(r) => {
          inputs.current[f.ad] = r;
          if (r && focusOther.current === f.ad) {
            focusOther.current = null;
            r.focus();
          }
        }}
        placeholder={f.yer}
        value={values[f.ad]}
        onChangeText={(v) => p.onChange(f.ad, v)}
        keyboardType={f.klavye ?? "default"}
        autoCapitalize={f.eposta ? "none" : undefined}
        autoCorrect={f.eposta ? false : undefined}
        returnKeyType={last ? "done" : "next"}
        submitBehavior={last ? "blurAndSubmit" : "submit"}
        onSubmitEditing={() => (!last ? next()?.focus() : locked ? locked.explain() : p.onSubmit())}
      />
    );
  };

  /** Tür · grup: hazır seçenekler çip; listede olmayan ad "Diğer" ile yazılır (eski serbest metin kayıtları da böyle açılır). */
  const choice = (f: PatientField, secenekler: ChoiceOption[], i: number) => {
    const active = turKipiBul(values[f.ad], secenekler);
    const other = active === "diger" || (active === null && p.otherOpen === f.ad);
    const chipId = f.ad === "species" ? "hasta-tur" : "hasta-grup";
    return (
      <View style={s.choice}>
        <Text style={s.label}>
          {f.etiket}
          {isRequired(f.ad) ? null : <Text style={s.optional}>{` (${optional})`}</Text>}
        </Text>
        <View accessibilityRole="radiogroup" accessibilityLabel={other ? undefined : f.etiket} accessibilityHint={isRequired(f.ad) ? undefined : optional}>
          <ChipRow>
            {secenekler.map((c) => (
              <Chip
                key={c.anahtar}
                label={c.etiket}
                left={tintIcon(c.simge, active === c.anahtar ? colors.accent : colors.text, s.chipIcon.width)}
                active={active === c.anahtar}
                // İsteğe bağlı seçim ikinci basışta kalkar (kutusu olmadığı için başka silme yolu yok).
                onPress={() => { if (p.otherOpen === f.ad) p.onOther(null); p.onChange(f.ad, active === c.anahtar && !isRequired(f.ad) ? "" : c.etiket); }}
                testID={`${chipId}-${c.anahtar}`}
              />
            ))}
            <Chip
              label={t("hasta.form.turDiger")}
              left={f.ad === "species" ? <SpeciesIcon color={other ? colors.accent : colors.text} size={s.chipIcon.width} /> : undefined}
              active={other}
              onPress={() => {
                // INC-E-25 (3) (E-G5H-5): bilinen tür (harf / dil duyarsız — etkin çiple AYNI kural) boşaltılır; serbest metin kalır.
                if (active && active !== "diger") p.onChange(f.ad, "");
                p.onOther(f.ad);
                if (other) inputs.current[f.ad]?.focus();
                else focusOther.current = f.ad;
              }}
              testID={`${chipId}-diger`}
            />
          </ChipRow>
        </View>
        {other ? box(f, i, { label: t("hasta.form.turDiger"), optionalText: undefined }) : errors[f.ad] ? (
          <View style={s.errorRow} accessible accessibilityRole="alert">
            <CircleAlert color={colors.dangerText} size={s.errorIcon.width} />
            <Text style={s.error}>{errors[f.ad]}</Text>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <Panel
      title={p.title}
      onClose={p.onCancel}
      testID="hasta-form"
      pinFooter
      footer={
        <>
          <View style={s.cancel}>
            <Button label={t("ayarlar.iptal")} variant="secondary" size="lg" onPress={p.onCancel} block />
          </View>
          <View style={s.submit}>
            <Button label={p.submitLabel} icon={<Check />} onPress={p.onSubmit} disabled={p.saving} locked={locked} block />
          </View>
        </>
      }
    >
      {fields.map((f, i) => (
        <View key={f.ad}>
          {f.secenekler ? choice(f, f.secenekler, i) : f.ad === "age" ? (
            // UX-012: yaş sayı + [yaş | ay] — 4 aylık yavru girilebilir; kayıt HER ZAMAN yıl (ondalık).
            <View style={s.age}>
              <View style={s.ageBox}>{box(f, i)}</View>
              <View style={s.ageUnit}>
                <Tabs
                  items={[
                    { key: "yil", label: t("hasta.form.yasBirimYil"), testID: "hasta-yas-birimi-yil" },
                    { key: "ay", label: t("hasta.form.yasBirimAy"), testID: "hasta-yas-birimi-ay" },
                  ]}
                  value={p.ageUnit}
                  onChange={p.onAgeUnit}
                />
              </View>
            </View>
          ) : box(f, i)}
        </View>
      ))}
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    choice: { gap: d.space.sm - 2 },
    label: { color: colors.textSecondary, fontSize: d.type.small, fontWeight: "500" },
    optional: { color: colors.textTertiary, fontWeight: "400" },
    errorRow: { flexDirection: "row", alignItems: "center", gap: d.space.sm - 2 },
    errorIcon: { width: d.type.small + 3 },
    error: { flexShrink: 1, color: colors.dangerText, fontSize: d.type.small },
    // Birim seçimi kutunun hizasında durur: etiketin boyu kadar aşağıdan başlar.
    age: { flexDirection: "row", alignItems: "flex-start", gap: d.space.sm },
    ageBox: { flex: 1, minWidth: 0 },
    ageUnit: { marginTop: Math.round(d.type.small * 1.35) + d.space.sm - 2 - d.space.xs },
    chipIcon: { width: d.control.icon },
    cancel: { flex: 0.6, minWidth: 96 },
    submit: { flex: 1, minWidth: 160 },
  });
