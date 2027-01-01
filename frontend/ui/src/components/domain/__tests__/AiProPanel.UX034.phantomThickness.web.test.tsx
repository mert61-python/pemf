// Author: mertaygn, cglrgrkn
/**
 * UX-034 (AI Pro paneli kolu; AYRI commit, mercek B): fantom kalınlığı girilmemişken (kalibrasyon kartı söyler) "Hazırlığı Başlat"
 * PASİF ve nedeni düğmenin altında "Önce fantom kalınlığını girin — Kabin kalibrasyonu › Örnek ayarları"; hazırlık hiç başlamaz
 * (/calibrate gitmez). KARŞIT: kalınlık varsa düğme açık. Düzen AiProPanel.AP_B10 ile aynı (web, araştırma, fantom seçili).
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = { active: false, localized: false };
let mockProposeSayac = 0;
let mockHesapRet = null as { durum: number; detay: string } | null; // `as`: hiç atanmasa da tür daralmaz (tsc)
let mockStartRet = null as { durum: number; detay: string } | null;
const ODAK = { kip: "KUYUCUK", doz_mT: 0.6, beklenen_mT: 0.6, tavan_mT: 1.2, pay_yuzde: 5, kuyular: [] };
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik"
      ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : mockDurum,
  ),
  apiPost: jest.fn(async (yol: string, _g: unknown, _f: unknown, opts?: { onHttpError?: (d: number, x?: string) => void }) => {
    if (yol === "/ai/pro/propose") {
      mockProposeSayac += 1;
      if (mockProposeSayac > 1 && mockHesapRet) {
        opts?.onHttpError?.(mockHesapRet.durum, mockHesapRet.detay);
        return null;
      }
      return {
        proposalId: `p${mockProposeSayac}`,
        specs: { organ_id: 11, duration_minutes: 20, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.2, 0, 0, 0, 0, 0, 0], P: [0, 0, 0, 0, 0, 0, 0],
          e_field: 0, model: "petri", target_label: "Kuyu C6", odak: ODAK },
        meta: {},
        expiresAt: 0,
      };
    }
    if (yol === "/ai/pro/start" && mockStartRet) {
      opts?.onHttpError?.(mockStartRet.durum, mockStartRet.detay);
      return null;
    }
    return { status: "success" };
  }),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: undefined, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import i18n from "i18next";
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";

import { apiPost } from "@/services/apiClient";

import { AiProPanel } from "../AiProPanel";

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { active: false, localized: false };
  (apiPost as jest.Mock).mockClear();
});
afterEach(() => jest.useRealTimers());

let mockFantomEksik = false;
jest.mock("@/components/domain/CabinCalibrationCard", () => {
  const React = require("react");
  return {
    CabinCalibrationCard: ({ onFantomEksik }: { onFantomEksik?: (e: boolean) => void }) => {
      React.useEffect(() => { onFantomEksik?.(mockFantomEksik); });
      return null;
    },
  };
});

beforeEach(() => { mockFantomEksik = false; });

async function panel() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  await act(async () => { jest.advanceTimersByTime(3000); await Promise.resolve(); });
  return u;
}
const NEDEN = "Önce fantom kalınlığını girin — Kabin kalibrasyonu › Örnek ayarları";

it("UX-034: fantom kalınlığı YOK → başlat PASİF + neden; basılsa da hazırlık BAŞLAMAZ (web: /ai/pro/hazirlik/baslat GİTMEZ)", async () => {
  mockFantomEksik = true;
  const u = await panel();
  expect(u.queryByText(NEDEN)).not.toBeNull();
  const dugme = u.getByLabelText(i18n.t("ai.pro.dugme.baslatEtiketArastirma"));
  expect(dugme.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
  await act(async () => { fireEvent.press(dugme); });
  // INC-B-12 (BULGU-4): web hazırlığı /ai/pro/hazirlik/baslat ile başlar — eski "/calibrate GİTMEZ" iddiası web'de boştu
  expect((apiPost as jest.Mock).mock.calls.filter((k) => k[0] === "/ai/pro/hazirlik/baslat")).toHaveLength(0);
  expect((apiPost as jest.Mock).mock.calls.filter((k) => k[0] === "/ai/pro/calibrate")).toHaveLength(0);
});

it("INC-B-12 GEÇ GELEN VERİ: kalınlık sonradan girilince (eksik → tamam) neden kalkar, başlat AÇILIR ve hazırlık başlar", async () => {
  mockFantomEksik = true;
  const u = await panel();
  expect(u.getByLabelText(i18n.t("ai.pro.dugme.baslatEtiketArastirma")).props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
  mockFantomEksik = false;
  await act(async () => { jest.advanceTimersByTime(3000); await Promise.resolve(); });
  expect(u.queryByText(NEDEN)).toBeNull();
  const dugme = u.getByLabelText(i18n.t("ai.pro.dugme.baslatEtiketArastirma"));
  expect(dugme.props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
  await act(async () => { fireEvent.press(dugme); });
  expect((apiPost as jest.Mock).mock.calls.filter((k) => k[0] === "/ai/pro/hazirlik/baslat").length).toBeGreaterThan(0);
});

it("KARŞIT UX-034: petri seçiliyken fantom eksikliği başlatmayı KAPATMAZ (yalnız fantom modelinde)", async () => {
  mockFantomEksik = true;
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["petri"]} kullaniciKipi="researcher" />);
  await act(async () => { jest.advanceTimersByTime(3000); await Promise.resolve(); });
  expect(u.queryByText(NEDEN)).toBeNull();
  expect(u.getByLabelText(i18n.t("ai.pro.dugme.baslatEtiketArastirma")).props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
});

it("KARŞIT UX-034: kalınlık VAR → neden yok, başlat açık", async () => {
  const u = await panel();
  expect(u.queryByText(NEDEN)).toBeNull();
  expect(u.getByLabelText(i18n.t("ai.pro.dugme.baslatEtiketArastirma")).props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
});
