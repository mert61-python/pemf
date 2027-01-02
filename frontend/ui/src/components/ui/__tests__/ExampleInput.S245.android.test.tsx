// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #2 — Samsung'da yalnız ÖRNEK yazı ("ör. 140", "Hasta veya Sahip Ara…") telefonun kendi el yazısı tipiyle çiziliyordu; yazılan değer
 * uygulamanın gömülü tipindeydi. Y871'den beri ikisi de telefonun yazı tipinde: örneği yine kutunun kendisi çizer, ekran ayrıca çizmez (2.4.6).
 */
import React from "react";
import { Platform, StyleSheet, TextInput } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";
import { SearchField } from "@/components/ui/ListToolbar";
import { TextField } from "@/components/ui/TextField";
import { colors } from "@/theme/tokens";

const os = Platform.OS;
afterEach(() => { Platform.OS = os; });

const field = (props: Partial<React.ComponentProps<typeof TextField>> = {}) => <TextField label="Nabız" placeholder="ör. 140" value="" testID="kutu" {...props} />;
type View = ReturnType<typeof render>;
const input = (u: View) => u.UNSAFE_getByType(TextInput);

describe.each(["android", "ios", "web"] as const)("%s", (platform) => {
  beforeEach(() => { Platform.OS = platform; });

  it("KRİTİK: örneği kutu çizer, rengi soluk ama okunur; ikinci bir yazı çizilmez", () => {
    const u = render(field());
    expect(input(u).props).toMatchObject({ placeholder: "ör. 140", placeholderTextColor: colors.textTertiary });
    expect(u.queryAllByText("ör. 140", { includeHiddenElements: true })).toHaveLength(0);
  });

  it("KRİTİK: arama kutusu aynı parçadır; yazılan metin dışarı gider", () => {
    const onChangeText = jest.fn();
    const u = render(<SearchField label="Hasta ara" placeholder="Hasta veya Sahip Ara…" value="" onChangeText={onChangeText} testID="ara" />);
    expect(input(u).props).toMatchObject({ placeholder: expect.stringMatching(/Ara…$/), placeholderTextColor: colors.textTertiary, disableFullscreenUI: true });
    fireEvent.changeText(u.getByTestId("ara"), "Pam");
    expect(onChangeText).toHaveBeenCalledWith("Pam");
  });

  it("kutu satırı doldurur; çok satırlı kutuda yazı üstten başlar", () => {
    const own = (props = {}) => StyleSheet.flatten(input(render(field(props))).props.style);
    expect(own().flex).toBe(1);
    expect(own({ multiline: true })).toMatchObject({ flex: 1, textAlignVertical: "top" });
  });
});
