// Author: mertaygn, cglrgrkn
/**
 * INC-D-68 WEB kolu: masaüstü penceresinde / tarayıcıda kabuğun ACİL DURDUR'u `document.body` portalıyla her Modal'ın üstündedir (D1.E05) →
 * hasta sayfası ve Seans Detayı sürüşte AÇIK KALIR (okunan kayıt kaybolmaz), kapatma istenmez, ileti YOK.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(async () => null), apiPost: jest.fn(), platformAlert: jest.fn() }));
const mockToast = jest.fn();
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockToast(...a) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { stm: "online", coils: [{ id: 1, running: true }], activeTreatment: { isActive: true } }, donanimBelirsiz: false }),
}));
jest.mock("@/services/moduller", () => ({ useModulSuruyor: () => false }));

import { act, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

import { HastaSayfasi } from "@/components/domain/HastaSayfasi";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";

it("KRİTİK: web'de sürüşte pencereler açık kalır; kapatma istenmez, ileti yok", async () => {
  const kapat = jest.fn();
  const bos = () => undefined;
  const e = render(
    <>
      <HastaSayfasi ad="Mia" adTek altBaslik="" bilgiler={[]} sonAnaliz={null} kapsam={{ scope: "mine", myEmail: "a@x.com" }} onDuzenle={bos} onSil={bos} onClose={kapat} />
      <SessionDetailModal visible sessionId={7} onClose={kapat} />
    </>,
  );
  await act(async () => {});
  expect(e.queryByTestId("hasta-sayfasi")).not.toBeNull();
  expect(e.queryByText(i18n.t("seans.detay.baslik") as unknown as string)).not.toBeNull();
  expect(kapat).not.toHaveBeenCalled();
  expect(mockToast).not.toHaveBeenCalled();
});
