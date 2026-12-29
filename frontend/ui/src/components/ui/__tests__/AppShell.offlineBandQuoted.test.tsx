// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-7 — analiz isteği gönderilemeyince ileti "Üstteki gösterge 'Çevrimdışı' ise…" diyordu; hayvan sahibinin ekranında öyle bir gösterge
 * yok, üstte "Cihaza bağlanılamıyor" bandı yazar. İletinin tırnak içindeki sözü, bağlantı koptuğunda ekranda gerçekten yazan sözdür.
 */
jest.mock("@/services/apiClient", () => ({
  ...jest.requireActual("@/services/apiClient"), platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null),
}));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
let mockMode: string;
let mockQuality: string;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], patient: null, activeTreatment: null }, connectionQuality: mockQuality, unreadCount: 0, reconnect: jest.fn() }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { Text } from "react-native";
import { act, render, screen } from "@testing-library/react-native";
import i18n from "i18next";
import { AppShell } from "@/components/ui/AppShell";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { aiHataMesaji } from "@/services/apiClient";

afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

const App = () => <ToastProvider><AppShell activeRoute="dashboard" onRouteChange={jest.fn()}><Text>içerik</Text></AppShell></ToastProvider>;

describe.each(["veterinarian", "researcher", "pet_owner"])("%s", (mode) => {
  it.each(["tr", "en"])("KRİTİK (%s): iletinin tırnak içindeki sözü bağlantı koptuğunda üstte yazar; bağlıyken yazmaz", async (lang) => {
    await act(async () => { await i18n.changeLanguage(lang); });
    mockMode = mode;
    mockQuality = "offline";
    const quoted = [...aiHataMesaji(new TypeError("Failed to fetch")).matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(quoted).toHaveLength(1);
    const u = render(<App />);
    expect(screen.queryAllByText(new RegExp(`^${quoted[0]}`)).length).toBeGreaterThan(0);
    mockQuality = "live";
    u.rerender(<App />);
    expect(screen.queryAllByText(new RegExp(quoted[0]))).toHaveLength(0);
  });
});
