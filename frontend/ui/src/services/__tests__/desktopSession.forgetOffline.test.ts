/**
 * 2.4.5 #39 + Y808 · Şifre değişince ya da hesap silinince başlatıcıya o hesabın internetsiz açma kaydını sildirme (SOZLESME H → L:
 * `cevrimdisi_sil`). Alan yalnız bu durumda gider; olağan devirde yoktur.
 */
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(), apiDelete: jest.fn(), apiPost: jest.fn(async () => null) }));
const mockGetSession = jest.fn();
jest.mock("@/services/supabaseAuth", () => ({ supabaseAuth: { auth: { getSession: () => mockGetSession() } } }));

import { Platform } from "react-native";
import { apiPost } from "@/services/apiClient";
import { forgetOfflineSignIn, pushDesktopSession } from "@/services/desktopSession";

const post = apiPost as jest.Mock;
const host = (hostname: string) => { (global as unknown as { window: unknown }).window = { location: { hostname } }; };
const os = Platform.OS;
beforeEach(() => {
  jest.clearAllMocks();
  (Platform as unknown as { OS: string }).OS = "web";
  host("127.0.0.1");
  mockGetSession.mockResolvedValue({ data: { session: { access_token: "a", refresh_token: "r", expires_at: 9, user: { email: "acik@b.co" } } } });
});
afterAll(() => { (Platform as unknown as { OS: string }).OS = os; });

it("açık oturumla birlikte silinecek hesabı bildirir", async () => {
  await forgetOfflineSignIn("silinen@b.co");
  expect(post.mock.calls[0].slice(0, 2)).toEqual([
    "/auth/desktop-session",
    { access_token: "a", refresh_token: "r", email: "acik@b.co", expires_at: 9, cevrimdisi_sil: "silinen@b.co" },
  ]);
});

it("açık oturum yoksa istek yok (çıkış işareti kaydı zaten siler)", async () => {
  mockGetSession.mockResolvedValue({ data: { session: null } });
  await forgetOfflineSignIn("silinen@b.co");
  expect(post).not.toHaveBeenCalled();
});

it("telefonda ve ağdaki tarayıcıda istek yok", async () => {
  host("192.168.1.20");
  await forgetOfflineSignIn("silinen@b.co");
  expect(mockGetSession).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
});

it("olağan devirde alan hiç yoktur", async () => {
  await pushDesktopSession({ access_token: "a", refresh_token: "r" });
  expect(Object.keys(post.mock.calls[0][1])).not.toContain("cevrimdisi_sil");
});
