// Author: mertaygn, cglrgrkn
/**
 * Ayarlar'ın klinik bölümleri yalnız sunucuda kilit açıkken vardır (2.4.5 · Y839): kapalıyken ne satır ne istek. Bilgi geç gelince bölüm
 * kendiliğinden belirir, kilit kapanınca kalkar ve açık olan bölüm boş kalmaz. GERÇEK: SettingsScreen. SAHTE: ağ, bağlamlar.
 */
const mockGet = jest.fn((_path: string) => new Promise(() => {}));
const mockPost = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (p: string) => mockGet(p), apiPost: (...a: unknown[]) => mockPost(...a), platformAlert: jest.fn(), platformConfirm: jest.fn() }));
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn(() => "") }));
jest.mock("@/services/discovery", () => ({ checkHealth: jest.fn(async () => true), discoverBackend: jest.fn(() => new Promise(() => {})) }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn(), supabaseAuth: { rpc: () => new Promise(() => undefined) } }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: true, snapshot: {} }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockMode: string | null = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), userMode: mockMode, isExpert: mockMode === "veterinarian", isResearcher: mockMode === "researcher" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => (f: unknown) => f }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { give, Rights } from "@/context/__tests__/accessRig";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { lockOf } from "@/services/__tests__/accessBody";
import { wideWindow } from "./controlScreenKit";

const draw = async () => { const u = render(<Rights><SettingsScreen /></Rights>); await act(async () => {}); return u; };
const sections = (u: Awaited<ReturnType<typeof draw>>) => u.queryAllByTestId(/^ayar-bolum-(?!listesi)/).map((n) => n.props.testID.replace("ayar-bolum-", ""));
let size: jest.SpyInstance | null = null;
beforeEach(() => { mockMode = "veterinarian"; jest.clearAllMocks(); });
afterEach(() => { size?.mockRestore(); size = null; });

it.each(["veterinarian", "researcher", "pet_owner", null])("kilit kapalıyken (%s) bölüm yok, hak isteği yok; açılınca bölüm belirir", async (mode) => {
  mockMode = mode;
  const u = await draw();
  expect(sections(u)).not.toContain("moduller");
  expect(mockGet.mock.calls.concat(mockPost.mock.calls).filter(([p]) => String(p).startsWith("/access"))).toEqual([]);
  give({});
  expect(sections(u)).toContain("moduller");
});

it("«Ekibim» yalnız ekip yönetme izni olanda; ev sahibi profilinde hiç yok; altında kliniğin adı yazar", async () => {
  const u = await draw();
  give({ role: "veterinarian" });
  expect(sections(u)).not.toContain("ekip");
  give({ role: "clinic_admin" });
  expect(sections(u)).toContain("ekip");
  expect(u.getByText("Örnek Klinik")).toBeTruthy();
  await act(async () => { fireEvent.press(u.getByTestId("ayar-bolum-ekip")); });
  expect(u.getByTestId("ekip-bekleniyor")).toBeTruthy();
  give({ role: "veterinarian" });
  expect([!!u.queryByTestId("ekip-bekleniyor"), sections(u).includes("hesap")]).toEqual([false, true]);
  u.unmount();
  mockMode = "pet_owner";
  const owner = await draw();
  give({ role: "clinic_admin" });
  expect(sections(owner)).not.toContain("ekip");
});

it("telefonda satırın altında kaç modülün açık olduğu yazar; dokununca bölüm açılır, kilit kapanınca listeye dönülür", async () => {
  const u = await draw();
  give({ locks: { yara: lockOf("module_not_licensed", "expired"), bobrek: lockOf("module_not_licensed", "clinic_not_licensed") } });
  expect(u.getByText("6 açık, 2 kapalı")).toBeTruthy();
  await act(async () => { fireEvent.press(u.getByTestId("ayar-bolum-moduller")); });
  expect(u.getByTestId("moduller-liste")).toBeTruthy();
  give(null);
  expect([!!u.queryByTestId("moduller-liste"), sections(u).includes("hesap")]).toEqual([false, true]);
});

it("bilgisayarda sekmedir; açıkken kilit kapanırsa ilk bölüm gelir", async () => {
  size = wideWindow();
  const u = await draw();
  give({});
  await act(async () => { fireEvent.press(u.getByTestId("ayar-bolum-moduller")); });
  expect(u.getByTestId("ayar-bolumu-moduller")).toBeTruthy();
  give(null);
  expect(!!u.queryByTestId("ayar-bolumu-moduller")).toBe(false);
  expect(u.getByTestId("ayar-bolumu-hesap")).toBeTruthy();
});
