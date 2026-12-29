// Author: mertaygn, cglrgrkn
/**
 * INC-B-17 (erken inceleme B:G5b-3a G5b3a-1 / PUI-01, Y650): UX-085 "Yeniden hesapla"yı Onayla'nın yanına (altlık) taşırken `!surusKapali` şartı
 * koydu; FocusSummary'nin gövde düğmesi de `disDugme` yüzünden çizilmiyor → kedi panelinde (sürüş KAPALI, Y142) doz / amaç değişince harita soluk,
 * değerler "—" ve uygulayacak HİÇBİR düğme yoktu. SÖZLEŞME: sürüş kapalıyken de kirli seçimde altlıkta "Yeniden hesapla" görünür ve aynı
 * argümanlarla ister; onay düğmesi "Sürüş kapalı" PASİF KALIR (Y142 — bu öneriyle sürüş yok).
 */
import { fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

import { AiSpecApprovalModal } from "../AiSpecApprovalModal";

const ODAK = { kip: "KEDI_TV", doz_mT: 0.8, beklenen_mT: 0.79, tavan_mT: 1.5, cevre_mT: null, oran: 0.7, pay_yuzde: 5 };
const SPECS = { organ_id: 2, duration_minutes: 15, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3], P: [0, 0, 0, 0, 0, 0, 0], e_field: 0.2 };

beforeEach(async () => {
  await i18n.changeLanguage("tr");
});

it("KRİTİK INC-B-17: kedi önerisinde sürüş KAPALIYKEN doz değişince 'Yeniden hesapla' altlıkta görünür ve ister; onay 'Sürüş kapalı' pasif kalır", () => {
  const hesapla = jest.fn();
  const u = render(
    <AiSpecApprovalModal
      visible
      specs={{ ...SPECS, odak: ODAK } as never}
      meta={null}
      onApprove={jest.fn()}
      onReject={() => {}}
      onDismiss={() => {}}
      onYenidenHesapla={hesapla}
      surusKapali="Kedi AI Pro sürüşü kapalı."
    />,
  );
  expect(u.queryByTestId("odak-yeniden-hesapla")).toBeNull(); // temiz: yeniden hesap gerekmez
  fireEvent.changeText(u.getByTestId("odak-doz-girdi"), "1,1");
  const dugme = u.queryByTestId("odak-yeniden-hesapla");
  expect(dugme).not.toBeNull();
  expect(dugme!.props.accessibilityState.disabled).toBe(false);
  fireEvent.press(dugme!);
  expect(hesapla).toHaveBeenCalledWith(1.1, "KEDI_TV", undefined, "odakli");
  // doz önerininkine dönünce seçim temiz → yeniden hesap düğmesi kalkar (yalnız KİRLİ seçimde)
  fireEvent.changeText(u.getByTestId("odak-doz-girdi"), "0,80");
  expect(u.queryByTestId("odak-yeniden-hesapla")).toBeNull();
  // Y142: bu öneriyle sürüş yok — onay düğmesi "Sürüş kapalı", pasif
  expect(u.getByText("Sürüş kapalı")).toBeTruthy();
  expect(u.queryByTestId("ai-onay-onayla")).toBeNull();
});
