// Author: mertaygn, cglrgrkn
/** Hasta / örnek formunun görünüşü (tasarım s. 16, 17, 82, 119): çipler, "Diğer" kutusu, hatanın yeri, isteğe bağlı alanlar. */
import React, { useRef, useState } from "react";
import { StyleSheet, TextInput } from "react-native";
import { fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import { type AgeUnit, PatientForm, type PatientField, type PatientFieldName } from "@/components/domain/PatientForm";
import { SpeciesIcon } from "@/components/domain/SpeciesIcon";
import { colors } from "@/theme/tokens";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);
const EMPTY = { name: "", species: "", breed: "", age: "", weight: "", owner: "", vet_contact: "", owner_email: "" };
const FIELDS: PatientField[] = [
  { ad: "name", etiket: "Ad", yer: "örn. Mia" },
  { ad: "species", etiket: "Tür", yer: "tür yazın", secenekler: [{ anahtar: "kedi", etiket: "Kedi", esler: ["Kedi", "Cat"], simge: <SpeciesIcon species="Kedi" /> }] },
  { ad: "owner", etiket: "Grup", yer: "grup yazın", secenekler: [{ anahtar: "deney", etiket: "Deney grubu" }] },
  { ad: "age", etiket: "Yaş", yer: "sayı", klavye: "numeric" },
  { ad: "weight", etiket: "Kilo", yer: "sayı", birim: "kg" },
  { ad: "owner_email", etiket: "E-posta", yer: "ad@site.com", eposta: true, klavye: "email-address" },
];
const onSubmit = jest.fn();
const onCancel = jest.fn();
let values: typeof EMPTY = EMPTY;
let unit: AgeUnit = "yil";
function Form({ start = {}, errors = {}, saving = false }: { start?: Partial<typeof EMPTY>; errors?: Partial<Record<PatientFieldName, string>>; saving?: boolean }) {
  const [v, setV] = useState({ ...EMPTY, ...start });
  const [other, setOther] = useState<PatientFieldName | null>(null);
  const [ageUnit, setAgeUnit] = useState<AgeUnit>("yil");
  const inputs = useRef<Partial<Record<PatientFieldName, TextInput | null>>>({});
  values = v;
  unit = ageUnit;
  return (
    <PatientForm title="Yeni Hasta Ekle" fields={FIELDS} values={v} errors={errors} onChange={(k, x) => setV((o) => ({ ...o, [k]: x }))}
      ageUnit={ageUnit} onAgeUnit={setAgeUnit} otherOpen={other} onOther={setOther} inputs={inputs} saving={saving}
      submitLabel="Kaydet" onSubmit={onSubmit} onCancel={onCancel} />
  );
}
const selected = (u: ReturnType<typeof render>, id: string) => u.getByTestId(id).props.accessibilityState.selected;
beforeEach(() => { onSubmit.mockClear(); onCancel.mockClear(); });

it("tür çiplerinin simgesi yazıyla aynı renkte, seçilince vurgu renginde; 'Diğer'in simgesi yalnız türde (s. 16)", () => {
  const u = render(<Form />);
  const icons = () => u.UNSAFE_getAllByType(SpeciesIcon).map((i) => [i.props.species, i.props.color]);
  expect(icons()).toEqual([["Kedi", colors.text], [undefined, colors.text]]);
  fireEvent.press(u.getByTestId("hasta-tur-kedi"));
  expect(icons()).toEqual([["Kedi", colors.accent], [undefined, colors.text]]);
  fireEvent.press(u.getByTestId("hasta-tur-diger"));
  expect(icons()).toEqual([["Kedi", colors.text], [undefined, colors.accent]]);
});

it("KRİTİK: 'Diğer' kutuyu açar ve imleci içine koyar; yazılan tür kaydedilir, hazır çip kutuyu kapatır", () => {
  const u = render(<Form />);
  expect(u.queryByPlaceholderText("tür yazın")).toBeNull();
  /** Kutunun kendisi (sahte TextInput'ların `focus`u ortaktır; hangisinin odaklandığını çağrının `this`i söyler). */
  const field = (label: string) => u.UNSAFE_getAllByType(TextInput).find((n: { props: { accessibilityLabel?: string } }) => n.props.accessibilityLabel === label)!.instance as { focus: jest.Mock };
  const { focus } = field("Ad");
  focus.mockClear();
  fireEvent.press(u.getByTestId("hasta-tur-diger"));
  const box = u.getByPlaceholderText("tür yazın");
  expect(box.props.accessibilityLabel).toBe("Tür"); // görünen etiket "Diğer", okunan ad alanın adı
  expect(focus.mock.contexts.at(-1)).toBe(field("Tür"));
  const once = focus.mock.calls.length;
  fireEvent.changeText(box, "Tavşan");
  expect(focus.mock.calls.length).toBe(once); // yazarken yeniden odaklanmaz
  expect([values.species, selected(u, "hasta-tur-diger")]).toEqual(["Tavşan", true]);
  fireEvent.press(u.getByTestId("hasta-tur-diger")); // açıkken ikinci basış yazılanı silmez, kutuya döner
  expect([values.species, focus.mock.calls.length]).toEqual(["Tavşan", once + 1]);
  fireEvent.press(u.getByTestId("hasta-tur-kedi"));
  expect([values.species, u.queryByPlaceholderText("tür yazın")]).toEqual(["Kedi", null]);
});

it("'Diğer' bilinen türü boşaltır; kutu boşken hazır çipe basılınca 'Diğer' kapanır", () => {
  const u = render(<Form start={{ species: "cat" }} />);
  expect(selected(u, "hasta-tur-kedi")).toBe(true);
  fireEvent.press(u.getByTestId("hasta-tur-diger"));
  expect([values.species, selected(u, "hasta-tur-diger"), selected(u, "hasta-tur-kedi")]).toEqual(["", true, false]);
  fireEvent.press(u.getByTestId("hasta-tur-kedi"));
  expect([selected(u, "hasta-tur-diger"), selected(u, "hasta-tur-kedi")]).toEqual([false, true]);
});

it("KRİTİK: isteğe bağlı grup ikinci basışta kalkar; zorunlu tür kalkmaz", () => {
  const u = render(<Form />);
  fireEvent.press(u.getByTestId("hasta-grup-deney"));
  expect(values.owner).toBe("Deney grubu");
  fireEvent.press(u.getByTestId("hasta-grup-deney"));
  expect(values.owner).toBe("");
  fireEvent.press(u.getByTestId("hasta-tur-kedi"));
  fireEvent.press(u.getByTestId("hasta-tur-kedi"));
  expect(values.species).toBe("Kedi");
});

it("KRİTİK: hata kendi alanının altında yazar; çip alanında uyarı olarak okunur, kutu açıksa kutunun altına geçer", () => {
  const u = render(<Form errors={{ name: "Adını yazın.", species: "Türü seçin." }} />);
  expect(u.getByLabelText("Ad").props.accessibilityHint).toBe("Adını yazın.");
  const alert = u.getAllByRole("alert").find((n) => within(n).queryByText("Türü seçin."));
  expect(alert).toBeDefined();
  expect(StyleSheet.flatten(u.getByText("Türü seçin.").props.style).flex).toBe(1); // uzun hatada simge ezilmez
  fireEvent.press(u.getByTestId("hasta-tur-diger"));
  expect(u.getAllByText("Türü seçin.")).toHaveLength(1);
  expect(u.getByPlaceholderText("tür yazın").props.accessibilityHint).toBe("Türü seçin.");
});

it("isteğe bağlı alanlar etiketinde ve ekran okuyucuda söylenir; zorunlu ad ve türde söylenmez", () => {
  const u = render(<Form />);
  const optional = T("hasta.form.istegeBagli");
  expect(["Ad", "Yaş", "E-posta"].map((l) => u.getByLabelText(l).props.accessibilityHint)).toEqual([undefined, optional, optional]);
  expect(["Tür", "Grup"].map((l) => u.getByLabelText(l).props.accessibilityHint)).toEqual([undefined, optional]);
  expect(u.queryByText(`Grup (${optional})`)).not.toBeNull();
  expect(u.queryByText("Tür")).not.toBeNull();
});

it("kilo birimi kutuda; yaş birimi sekmeyle değişir; e-posta kendiliğinden büyük harfle başlamaz", () => {
  const u = render(<Form />);
  expect(u.queryByText("kg")).not.toBeNull();
  fireEvent.press(u.getByTestId("hasta-yas-birimi-ay"));
  expect(unit).toBe("ay");
  expect([u.getByLabelText("E-posta").props.autoCapitalize, u.getByLabelText("E-posta").props.autoCorrect, u.getByLabelText("Ad").props.autoCapitalize]).toEqual(["none", false, undefined]);
});

it("Kaydet / İptal / X; klavyede son kutu kaydeder; kaydedilirken Kaydet kapalı", () => {
  const u = render(<Form />);
  fireEvent.press(u.getByText("Kaydet"));
  fireEvent(u.getByLabelText("E-posta"), "submitEditing");
  expect(onSubmit).toHaveBeenCalledTimes(2);
  fireEvent.press(u.getByText(T("ayarlar.iptal")));
  expect(onCancel).toHaveBeenCalledTimes(1);
  u.unmount();
  const v = render(<Form saving />);
  fireEvent.press(v.getByText("Kaydet"));
  expect(onSubmit).toHaveBeenCalledTimes(2);
});

it("klavyenin «ileri» tuşu: sonraki kutu çizili değilse (hazır seçenekli alan) ne kaydeder ne hata verir; çiziliyse oraya geçer", () => {
  const u = render(<Form />);
  const input = (label: string) => u.UNSAFE_getAllByType(TextInput).find((n: { props: { accessibilityLabel?: string } }) => n.props.accessibilityLabel === label)!;
  const { focus } = input("Yaş").instance as { focus: jest.Mock };
  focus.mockClear();
  fireEvent(input("Yaş"), "submitEditing");
  expect(focus).toHaveBeenCalledTimes(1);
  u.unmount();
  const only = render(<PatientForm title="Yeni" fields={[FIELDS[0], FIELDS[1]]} values={EMPTY} errors={{}} onChange={jest.fn()} ageUnit="yil" onAgeUnit={jest.fn()}
    otherOpen={null} onOther={jest.fn()} inputs={{ current: {} }} saving={false} submitLabel="Kaydet" onSubmit={onSubmit} onCancel={onCancel} />);
  fireEvent(only.getByPlaceholderText("örn. Mia"), "submitEditing");
  expect(onSubmit).not.toHaveBeenCalled();
});
