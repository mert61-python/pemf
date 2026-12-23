// Author: mertaygn, cglrgrkn
/**
 * INC-D-14 (erken inceleme D:G5-M DG5M-1, UX-070) — karşılama rozeti `dogrulanamadi` olduğu HER durumda "İnternet yok — çalışmaya devam eder"
 * diyordu; oysa bayrak internet VARKEN de kalkıyor: abonelik RPC'si yetki reddi (42501 / 401 / 403) ve launcher'dan çevrimdışı devralınan
 * oturum (internet geri gelse de oturum yenilenene dek). Hekim internetin olmadığını sanıyordu. Artık bağlam NEDENİ söyler
 * (`dogrulamaNedeni`: "ag" | "yetki" | "cevrimdisiOturum"); rozet "İnternet yok"u YALNIZ ağ hatasında gösterir, öteki nedenlerde rozet YOK
 * (UX-070: "İnternet yok" ya da hiç — Y562 abonelik dili GERİ GELMEZ; Y58: yer tutucu "Başlangıç" / deneme yine gösterilmez).
 * GERÇEK: EntitlementProvider + WelcomeScreen. SAHTE: Supabase istemcisi yanıtları, oturum.
 */
jest.mock("@/services/supabaseAuth", () => ({
  supabaseAuth: { auth: { getUser: jest.fn(), getSession: jest.fn() }, rpc: jest.fn(), from: jest.fn() },
}));
jest.mock("@/services/apiClient", () => ({ setEntitlementHeaders: jest.fn(), setAuthBearer: jest.fn() }));
const mockDepo = { setItem: jest.fn(async () => undefined), getItem: jest.fn(async () => null) };
jest.mock("@react-native-async-storage/async-storage", () => ({ __esModule: true, default: mockDepo, ...mockDepo }));
let mockSession: { email: string; cevrimdisi?: boolean } | null = null;
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: mockSession }) }));

import React from "react";
import { render, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import { AuthRetryableFetchError } from "@supabase/supabase-js";
import { supabaseAuth } from "@/services/supabaseAuth";
import { EntitlementProvider, useEntitlement } from "@/context/EntitlementContext";

const sb = supabaseAuth as unknown as { auth: { getUser: jest.Mock; getSession: jest.Mock }; rpc: jest.Mock };
const KULLANICI = { data: { user: { id: "u1", created_at: new Date().toISOString() } }, error: null };

function Neden() {
  const { dogrulanamadi, dogrulamaNedeni } = useEntitlement();
  return <Text testID="neden">{`${dogrulanamadi}|${dogrulamaNedeni ?? "yok"}`}</Text>;
}
async function neden(): Promise<string> {
  const u = render(<EntitlementProvider><Neden /></EntitlementProvider>);
  let son = "";
  await waitFor(() => {
    son = String(u.getByTestId("neden").props.children);
    expect(son.startsWith("true|") || son === "false|yok").toBe(true);
    expect(son).not.toBe("false|yok");
  });
  u.unmount();
  return son;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSession = { email: "vet@klinik.com" };
  sb.auth.getSession.mockResolvedValue({ data: { session: null } });
});

it("KRITIK INC-D-14: ağ hatası → neden 'ag'", async () => {
  sb.auth.getUser.mockResolvedValue({ data: { user: null }, error: new AuthRetryableFetchError("Failed to fetch", 0) });
  expect(await neden()).toBe("true|ag");
});

it("KRITIK INC-D-14: RPC ağ reddi (status 0) → 'ag'; yetki reddi (42501 / 403) → 'yetki' (internet VAR)", async () => {
  sb.auth.getUser.mockResolvedValue(KULLANICI);
  sb.rpc.mockReturnValue({ maybeSingle: async () => ({ data: null, error: { message: "x" }, status: 0 }) });
  expect(await neden()).toBe("true|ag");
  sb.rpc.mockReturnValue({ maybeSingle: async () => ({ data: null, error: { code: "42501", message: "izin" }, status: 401 }) });
  expect(await neden()).toBe("true|yetki");
  sb.rpc.mockReturnValue({ maybeSingle: async () => ({ data: null, error: { code: "PGRST", message: "y" }, status: 403 }) });
  expect(await neden()).toBe("true|yetki");
});

it("KRITIK INC-D-14: launcher'dan çevrimdışı devralınan oturum → 'cevrimdisiOturum' (hak sorgulanmaz)", async () => {
  mockSession = { email: "vet@klinik.com", cevrimdisi: true };
  expect(await neden()).toBe("true|cevrimdisiOturum");
  expect(sb.auth.getUser).not.toHaveBeenCalled();
});

it("KARŞIT: hak öğrenildiyse neden YOK", async () => {
  sb.auth.getUser.mockResolvedValue(KULLANICI);
  sb.rpc.mockReturnValue({
    maybeSingle: async () => ({ data: { tier: "pro", status: "active", addons: [], trial_ends_at: null, current_period_end: null }, error: null, status: 200 }),
  });
  const u = render(<EntitlementProvider><Neden /></EntitlementProvider>);
  await waitFor(() => expect(sb.rpc).toHaveBeenCalled());
  await waitFor(() => expect(String(u.getByTestId("neden").props.children)).toBe("false|yok"));
});
