/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * BG3 · BG95 — soru penceresi açık menünün / panelin ARKASINDA kalmaz (profil menüsü, "Daha Fazla", e-posta hesapları, bildirimler).
 * Düzenek (react-native-web): her Modal, body'nin sonuna TAKILDIĞI anda eklenir ve hepsi `z-index: 9999`'dur → sonra takılan üsttedir.
 * Onay sağlayıcısı uygulama kökündedir (`app/_layout.tsx`); kartını baştan takılı tutunca sonra takılan her menü onu örtüyordu.
 * GERÇEK: ApprovalDialogProvider + köprü, apiClient, AccountMenu, NotificationCenter, RN-web Modal. Sahte: bağlamlar.
 * MUTASYON: kart hep takılı kalırsa (`visible={!!ust}`) ya da `key` kalkarsa KIRMIZI.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
const mockCik = jest.fn(async () => ({ ok: true }));
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ session: { email: "a@klinik.com" }, hesaplar: ["a@klinik.com", "b@klinik.com"], hesabaGec: jest.fn(), hesaptanCik: mockCik, hesapEkle: jest.fn() }),
}));
const mockTemizle = jest.fn();
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: [], activeTreatment: { isActive: false }, notifications: [{ id: 1, level: "info", message: "Bağlandı", timestamp: "2026-12-28T09:00:00" }] },
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: mockTemizle, donanimBelirsiz: false,
  }),
}));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => null }));
jest.mock("@/services/supabaseAuth", () => ({
  supabaseAuth: { auth: {} },
  oturumDeposu: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));

import React, { act } from "react";
import { Modal, Text } from "react-native";
import i18n from "i18next";
import { AccountMenu } from "@/components/domain/AccountMenu";
import { NotificationActions } from "@/components/ui/NotificationActions";
import { NotificationCenter } from "@/components/ui/NotificationCenter";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { platformConfirm } from "@/services/apiClient";
import { Sahne } from "../../../context/__tests__/operatorRig";

let s: Sahne;
let ac: (x: boolean) => void;
beforeEach(() => { mockCik.mockClear(); mockTemizle.mockClear(); s = new Sahne(); });
afterEach(async () => { await s.sok(); });

/** Uygulama açılışının sırası: sağlayıcı önce takılır, menü / panel sonra açılır. */
async function menuyleAc(menu: React.ReactNode) {
  function Kabuk() {
    const [acik, setAcik] = React.useState(false);
    ac = setAcik;
    return <ApprovalDialogProvider>{acik ? menu : null}</ApprovalDialogProvider>;
  }
  await s.ciz(<Kabuk />);
  await act(async () => ac(true));
  await s.bosalt();
}
/** Soru, açıldıktan 400 ms sonra yanıt alır (2.4.5): saat ilerletilir, sonra basılır. */
async function answer(testid: string) {
  const now = Date.now();
  const clock = jest.spyOn(Date, "now").mockImplementation(() => now + 400);
  await s.testIdTikla(testid);
  clock.mockRestore();
}
/** Eşit z-index'te DOM sırası kazanır → en üst katman, içeriği olan SON body çocuğu. */
const enUstte = (testid: string) => {
  const dolu = Array.from(document.body.children).filter((c) => c.childElementCount > 0);
  return !!dolu[dolu.length - 1].querySelector(`[data-testid="${testid}"]`);
};

it("KRİTİK (BG3): «E-posta hesapları» penceresindeki «Çıkış» sorusu pencerenin ÜSTÜNDE açılır; onaylanınca o hesaptan çıkılır", async () => {
  await menuyleAc(<AccountMenu visible onClose={jest.fn()} onTumundenCik={jest.fn()} />);
  await s.tikla(i18n.t("hesap.menu.hesaptanCikEtiketi", { e: "b@klinik.com" }));
  expect(enUstte("onay-penceresi")).toBe(true);
  await answer("onay-penceresi-onay");
  expect(mockCik).toHaveBeenCalledWith("b@klinik.com");
  expect(document.querySelector('[data-testid="onay-penceresi"]')).toBeNull();
});

it("KRİTİK (BG95): bildirim panelindeki «Temizle» sorusu panelin ÜSTÜNDE açılır; İptal'de bildirimler silinmez", async () => {
  await menuyleAc(<Modal visible transparent><NotificationActions /><NotificationCenter /></Modal>);
  await s.metneTikla(i18n.t("ortak.temizle"));
  expect(enUstte("onay-penceresi")).toBe(true);
  await answer("onay-penceresi-vazgec");
  expect(document.querySelector('[data-testid="onay-penceresi"]')).toBeNull();
  expect(mockTemizle).not.toHaveBeenCalled();
});

it("KRİTİK: soru beklerken açılan pencere, sıradaki soruyu ÖRTMEZ (her soru yeniden takılır)", async () => {
  await menuyleAc(<Modal visible transparent><Text>menü</Text></Modal>);
  await act(async () => ac(false));
  await act(async () => { void platformConfirm("Birinci", "1"); void platformConfirm("İkinci", "2"); });
  await act(async () => ac(true)); // birinci soru açıkken yeni pencere
  await answer("onay-penceresi-onay");
  expect(document.querySelector('[data-testid="onay-penceresi-baslik"]')?.textContent).toBe("İkinci");
  expect(enUstte("onay-penceresi")).toBe(true);
});
