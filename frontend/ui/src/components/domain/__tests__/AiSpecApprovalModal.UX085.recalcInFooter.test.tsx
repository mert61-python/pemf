// Author: mertaygn, cglrgrkn
/**
 * UX-085 (istem 136B G5b-3a, B1 AZ; mercek B): petri öneride başka kuyuya dokununca 5 turuncu / kırmızı ileti ("Önceki plan …", "Seçilen kuyu:
 * … basın", "Değişiklikler henüz uygulanmadı …", "Onay pasif …", "Önceki plan — yeniden hesaplanmadı") + soluk harita / tablo; hepsinin
 * "bas" dediği "Yeniden hesapla" görünüm alanının dışındaydı. SÖZLEŞME (az): kirliyken TEK ileti altlıkta ("Onay pasif: önce Yeniden hesapla'ya
 * basın …") ve "Yeniden hesapla" Onayla'nın YANINDA (altlık); basınca gövdedeki eski düğmeyle AYNI argümanlar (doz, kip, seçilen kuyu, amaç);
 * doz geçersizken pasif. Onay kapısı AYNEN (kirliyken pasif). KARŞIT: temizken altlıkta yalnız Reddet + Onayla.
 * Y556: kuyu değiştirip yeniden hesaplama 2 tık + kaydırma → 2 tık, kaydırmasız (düğme sabit altlıkta).
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

import { laterPress } from "@/components/ui/__tests__/laterPress";
import { AiSpecApprovalModal } from "../AiSpecApprovalModal";

const KUYULAR = Array.from({ length: 24 }, (_, i) => ({
  etiket: `${"ABCD"[Math.floor(i / 6)]}${(i % 6) + 1}`,
  px: [100 + 40 * (i % 6), 60 + 40 * Math.floor(i / 6)],
  mT: 0.5 + 0.01 * i,
  secili: i === 8,
}));
const ODAK = { kip: "KUYUCUK", doz_mT: 0.6, beklenen_mT: 0.61, tavan_mT: 1.7, cevre_mT: 0.48, oran: 1.27, pay_yuzde: 7.4, kuyular: KUYULAR };
const SPECS = {
  organ_id: 9, duration_minutes: 5, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.2, 0.1, 0.3, 0, 0, 0.1, 0.2], P: [108, 0, 36, 0, 0, 72, 180],
  e_field: 0, model: "petri", target_label: "Kuyu B3",
};

function ac(onApprove = jest.fn(), odak: Record<string, unknown> = ODAK, onYenidenHesapla: jest.Mock = jest.fn()) {
  const el = (o: Record<string, unknown>) => (
    <AiSpecApprovalModal
      visible
      specs={{ ...SPECS, odak: o } as never}
      meta={{ reliability: 0.9, method: "aruco_pnp" }}
      onApprove={onApprove}
      onReject={() => {}}
      onDismiss={() => {}}
      onYenidenHesapla={onYenidenHesapla}
    />
  );
  const u = render(el(odak));
  return { u, yeniOneri: (o: Record<string, unknown>) => u.rerender(el(o)) };
}
const metin = (u: ReturnType<typeof render>) => JSON.stringify(u.toJSON());
/** Pencerede "Yeniden hesapla'ya basın" diyen ileti sayısı (nerede yazarsa yazsın). */
const iletiSayisi = (u: ReturnType<typeof render>) => (metin(u).match(/Yeniden hesapla'ya/g) ?? []).length;

it("KRİTİK UX-085: kuyu değişince TEK ileti altlıkta; 'Yeniden hesapla' Onayla'nın yanında, seçilen kuyuyla ister", () => {
  const hesapla = jest.fn();
  const { u } = ac(jest.fn(), ODAK, hesapla);
  expect(u.queryByTestId("odak-yeniden-hesapla")).toBeNull(); // temiz: altlıkta yalnız Reddet + Onayla
  fireEvent.press(u.getByTestId("odak-kuyu-C6"));
  expect(u.getByTestId("ai-onay-kirli")).toBeTruthy();
  expect(iletiSayisi(u)).toBe(1);
  expect(metin(u)).not.toContain("Seçilen kuyu: C6");
  expect(u.getByTestId("ai-onay-onayla").props.accessibilityState.disabled).toBe(true);
  const dugme = u.getByTestId("odak-yeniden-hesapla");
  expect(dugme.props.accessibilityState.disabled).toBe(false);
  fireEvent.press(dugme);
  expect(hesapla).toHaveBeenCalledWith(0.6, "KUYUCUK", "C6", "odakli");
});

it("UX-085: doz / kip değişince de altlık düğmesi aynı argümanlarla; geçersiz dozda PASİF ve istek gitmez", () => {
  const hesapla = jest.fn();
  const { u } = ac(jest.fn(), ODAK, hesapla);
  fireEvent.changeText(u.getByTestId("odak-doz-girdi"), "0,8");
  fireEvent.press(u.getByTestId("odak-yeniden-hesapla"));
  expect(hesapla).toHaveBeenLastCalledWith(0.8, "KUYUCUK", undefined, "odakli");
  fireEvent.press(u.getByTestId("odak-kip-TUM_PETRI"));
  laterPress();
  fireEvent.press(u.getByTestId("odak-yeniden-hesapla"));
  expect(hesapla).toHaveBeenLastCalledWith(0.8, "TUM_PETRI", undefined, "odakli");
  fireEvent.changeText(u.getByTestId("odak-doz-girdi"), "abc");
  expect(u.getByTestId("odak-yeniden-hesapla").props.accessibilityState.disabled).toBe(true);
  laterPress();
  fireEvent.press(u.getByTestId("odak-yeniden-hesapla"));
  expect(hesapla).toHaveBeenCalledTimes(2);
});

it("KARŞIT UX-085: pencere meşgulken (busy) altlık düğmesi PASİF", () => {
  const hesapla = jest.fn();
  const u = render(
    <AiSpecApprovalModal visible specs={{ ...SPECS, odak: ODAK } as never} meta={{ reliability: 0.9, method: "aruco_pnp" }} busy
      onApprove={() => {}} onReject={() => {}} onDismiss={() => {}} onYenidenHesapla={hesapla} />,
  );
  fireEvent.press(u.getByTestId("odak-kuyu-C6"));
  expect(u.getByTestId("odak-yeniden-hesapla").props.accessibilityState.disabled).toBe(true);
});

it("KARŞIT UX-085: seçim değişip GERİ alınınca (temiz) altlık düğmesi kalkar, Onayla açılır", () => {
  const { u } = ac();
  fireEvent.press(u.getByTestId("odak-kip-TUM_PETRI"));
  expect(u.queryByTestId("odak-yeniden-hesapla")).not.toBeNull();
  fireEvent.press(u.getByTestId("odak-kip-KUYUCUK"));
  expect(u.queryByTestId("odak-yeniden-hesapla")).toBeNull();
  expect(u.getByTestId("ai-onay-onayla").props.accessibilityState.disabled).toBe(false);
});
