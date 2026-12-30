// Author: mertaygn, cglrgrkn
/**
 * BG68 — ret gerekçesi boşken «Reddet» soluk duruyordu, gerekçenin zorunlu olduğu hiçbir yerde yazmıyordu. BG75 — telefonda kuyu / doz
 * değiştirilince üç düğme tek sıraya sığmıyor, «Reddet» soldan kesiliyordu ("eddet") → düğme satırı alt satıra geçer.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { StyleSheet } from "react-native";

import { AiSpecApprovalModal } from "../AiSpecApprovalModal";

const SPECS = {
  organ_id: 2, duration_minutes: 5, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.2, 0.1, 0.3, 0, 0, 0.1, 0.2], P: [108, 0, 36, 0, 0, 72, 180],
  e_field: 0, model: "kedi",
};
const ac = (onReject = jest.fn()) =>
  render(<AiSpecApprovalModal visible specs={SPECS as never} meta={null} onApprove={() => {}} onReject={onReject} onDismiss={() => {}} />);

afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

it.each([
  ["tr", "Reddetmek için gerekçeyi yazın.", "Reddi onayla", "Öneriyi reddet", "Red gerekçesi"],
  ["en", "Write the reason to reject.", "Confirm rejection", "Reject the recommendation", "Rejection reason"],
])("KRİTİK BG68: gerekçe boşken nedeni yazar, yazılınca kalkar ve düğme çalışır (%s)", async (dil, neden, onayla) => {
  await act(async () => { await i18n.changeLanguage(dil); });
  const ret = jest.fn();
  const u = ac(ret);
  expect(u.queryByText(neden)).toBeNull(); // ret kutusu açılmadan yazmaz
  fireEvent.press(u.getByLabelText(i18n.t("ai.pro.onay.oneriyiReddet")));
  expect(u.getByText(neden)).toBeTruthy();
  const dugme = () => u.getByLabelText(onayla);
  expect(dugme().props.accessibilityState.disabled).toBe(true);
  expect(dugme().props.accessibilityHint).toBe(neden);
  const kutu = u.getByLabelText(i18n.t("ai.pro.degerlendirme.redGerekcesi"));
  fireEvent.changeText(kutu, "   "); // yalnız boşluk gerekçe değildir
  expect(u.getByText(neden)).toBeTruthy();
  fireEvent.changeText(kutu, " konum yanlış ");
  expect(u.queryByText(neden)).toBeNull();
  expect(dugme().props.accessibilityState.disabled).toBe(false);
  expect(dugme().props.accessibilityHint).toBeUndefined();
  fireEvent.press(dugme());
  expect(ret).toHaveBeenCalledWith("konum yanlış");
});

it("KRİTİK BG75: düğme satırı dar ekranda alt satıra geçer (Reddet kesilmez)", () => {
  const u = ac();
  const satir = (n: { parent: unknown; props: { style?: unknown } } | null): Record<string, unknown> => {
    for (let x = n; x; x = x.parent as typeof n) {
      const s = StyleSheet.flatten(x.props.style as never) as Record<string, unknown> | undefined;
      if (s?.flexDirection === "row" && s.justifyContent === "flex-end") return s;
    }
    throw new Error("düğme satırı bulunamadı");
  };
  // Yalnız `flexWrap` yetmez: web'de satır içeriği kadar genişler, 320–360 px telefonda kartın dışında kalırdı.
  expect(satir(u.getByTestId("ai-onay-onayla") as never)).toMatchObject({ flexWrap: "wrap", flexShrink: 1, maxWidth: "100%" });
});

it("KRİTİK BG92: ret kutusunda «Vazgeç»e çift basışın ikincisi, yerine gelen «Onayla ve Başlat»ı işletmez; yarım saniye sonra işletir", () => {
  const approve = jest.fn();
  const u = render(<AiSpecApprovalModal visible specs={SPECS as never} meta={null} onApprove={approve} onReject={jest.fn()} onDismiss={() => {}} />);
  const pressedAt = Date.now();
  const clock = jest.spyOn(Date, "now").mockReturnValue(pressedAt);
  fireEvent.press(u.getByLabelText(i18n.t("ai.pro.onay.oneriyiReddet")));
  fireEvent.press(u.getByText(i18n.t("ortak.vazgec")));
  clock.mockReturnValue(pressedAt + 499);
  fireEvent.press(u.getByTestId("ai-onay-onayla"));
  expect(approve).not.toHaveBeenCalled();
  clock.mockReturnValue(pressedAt + 1000);
  fireEvent.press(u.getByTestId("ai-onay-onayla"));
  expect(approve).toHaveBeenCalledTimes(1);
  clock.mockRestore();
});
