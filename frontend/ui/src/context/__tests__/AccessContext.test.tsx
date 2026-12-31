// Author: mertaygn, cglrgrkn
/**
 * Hak bilgisinin tek deposu. İki yön birlikte: kilit kapalıyken istek 0 ve her şey açık (yanlış kapanmaz); kilit açıkken bilgi geç de gelse,
 * hesap da değişse, sunucu reddetse de ekran doğru hâle gelir (yanlış açık kalmaz).
 */
import React from "react";
import { AppState, Text, type AppStateStatus } from "react-native";
import { act, render } from "@testing-library/react-native";
import { ACCESS_REFUSAL_GAP_MS, ACCESS_RENEW_MS, ACCESS_TTL_MS, AccessProvider, useAccess, type AccessContextValue } from "@/context/AccessContext";
import { useModule } from "@/hooks/useModule";
import { apiDelete, apiGet, apiPost, authHeaders, setAuthBearer } from "@/services/apiClient";
import { serviceConfig } from "@/services/config";
import { accessBody, lockOf } from "@/services/__tests__/accessBody";

let mockSession: { email: string; token: string } | null;
let mockLive: { snapshot: { moduleLock?: string }; gercekSnapshot?: { moduleLock?: string }; tanitimAcik?: boolean };
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: mockSession }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));

const YARA = { yara: lockOf("module_not_licensed", "clinic_not_licensed") };
let calls: { method: string; path: string; auth?: string }[];
let answer: (path: string) => unknown;
let access: AccessContextValue;
let publishAppState: (s: AppStateStatus) => void;

function Probe() {
  access = useAccess();
  return <Text>{useModule("yara").open ? "açık" : "kilitli"}</Text>;
}
const tree = () => <AccessProvider><Probe /></AccessProvider>;
const settle = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
const pass = async (ms: number) => { act(() => jest.advanceTimersByTime(ms)); await settle(); };
const paths = () => calls.map((c) => `${c.method} ${c.path}`);
const START = ["GET /access/me", "POST /access/refresh"];
const open = async () => { const ui = render(tree()); await settle(); return ui; };

beforeEach(() => {
  jest.useFakeTimers();
  serviceConfig.apiBaseUrl = "http://127.0.0.1:8123/api";
  mockSession = { email: "a@klinik.com", token: "jeton-a" };
  mockLive = { snapshot: { moduleLock: "on" } };
  calls = [];
  answer = () => accessBody({ locks: YARA });
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  jest.spyOn(AppState, "addEventListener").mockImplementation((_e, f) => { publishAppState = f as typeof publishAppState; return { remove: () => undefined } as never; });
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace(serviceConfig.apiBaseUrl, "");
    calls.push({ method: init?.method ?? "GET", path, auth: (init?.headers as Record<string, string>)?.Authorization });
    const body = await answer(path);
    if (body instanceof Error) throw body;
    const { status = 200, json = body } = (body ?? {}) as { status?: number; json?: unknown };
    return { ok: status < 400, status, headers: { get: () => null }, json: async () => json, text: async () => JSON.stringify(json) };
  }) as unknown as typeof fetch;
});
afterEach(() => { setAuthBearer(null); jest.useRealTimers(); jest.restoreAllMocks(); });

describe("kilit kapalıyken bugünkü davranış", () => {
  it.each([[undefined], ["off"], ["log"]])("moduleLock %s: istek 0, başlık aynı, her şey açık; bir saat ve öne geliş de istek üretmez", async (moduleLock) => {
    const headers = authHeaders();
    mockLive = { snapshot: { moduleLock } };
    const ui = await open();
    await pass(ACCESS_RENEW_MS + 1);
    act(() => publishAppState("background"));
    act(() => publishAppState("active"));
    await settle();
    expect(calls).toEqual([]);
    expect(authHeaders()).toEqual(headers);
    expect(access).toMatchObject({ on: false, view: null, failed: false, loading: false });
    expect(ui.getByText("açık")).toBeTruthy();
  });
  it("sağlayıcı yokken de açık, işlevleri zararsız", async () => {
    render(<Probe />);
    await act(async () => { access.refreshIfStale(); await access.refresh(); });
    expect(calls).toEqual([]);
    expect(access.on).toBe(false);
  });
  it("giriş yapılmamışken sorulmaz", async () => {
    mockSession = null;
    await open();
    expect(calls).toEqual([]);
  });
  it("tanıtım açıkken istek yok ve her şey açık; tanıtım kapanınca okunur", async () => {
    mockLive = { snapshot: {}, gercekSnapshot: { moduleLock: "on" }, tanitimAcik: true };
    const ui = await open();
    await act(async () => { await access.refresh(); });
    expect([calls, access.on]).toEqual([[], false]);
    mockLive = { snapshot: {}, gercekSnapshot: { moduleLock: "on" }, tanitimAcik: false };
    ui.rerender(tree());
    await settle();
    expect(paths()).toEqual(START);
    expect(ui.getByText("kilitli")).toBeTruthy();
    // Tanıtım yeniden açılınca, bilgi elde olsa da kilit görünmez.
    mockLive = { ...mockLive, tanitimAcik: true };
    ui.rerender(tree());
    expect(ui.getByText("açık")).toBeTruthy();
  });
});

describe("kilit açıkken", () => {
  it("GEÇ GELEN BİLGİ: gelene dek açık, gelince kapanır; önce kayıt sonra internet", async () => {
    const release: ((v: unknown) => void)[] = [];
    answer = () => new Promise((r) => release.push(r));
    const ui = await open();
    expect(ui.getByText("açık")).toBeTruthy();
    expect(access).toMatchObject({ on: true, view: null, loading: true });
    release[0](accessBody({ locks: YARA }));
    await settle();
    expect(ui.getByText("kilitli")).toBeTruthy();
    release[1](accessBody());
    await settle();
    expect(paths()).toEqual(START);
    expect(ui.getByText("açık")).toBeTruthy(); // internetteki hak daha yeni
    expect(access.loading).toBe(false);
  });
  it("kilit ekran açıkken açılır ve kapanır: ikisi de kendiliğinden yansır, bilgi tutulmaz", async () => {
    mockLive = { snapshot: { moduleLock: "off" } };
    const ui = await open();
    mockLive = { snapshot: { moduleLock: "on" } };
    ui.rerender(tree());
    await settle();
    expect(ui.getByText("kilitli")).toBeTruthy();
    mockLive = { snapshot: { moduleLock: "off" } };
    ui.rerender(tree());
    await settle();
    expect(ui.getByText("açık")).toBeTruthy();
    expect(authHeaders().Authorization).toBeUndefined();
    await pass(ACCESS_RENEW_MS);
    expect(paths()).toEqual(START);
  });
  it("veri tabanındaki genel düğme kapalıysa (yanıt off) kilit yok, yedek kimlik bırakılır", async () => {
    answer = () => ({ lock: "off" });
    const ui = await open();
    expect(access).toMatchObject({ on: false, view: null });
    expect(ui.getByText("açık")).toBeTruthy();
    expect(authHeaders().Authorization).toBeUndefined();
  });
  it("60 sn içinde yeniden sorulmaz, sonra öne gelince sorulur; öne gelmeden sorulmaz", async () => {
    await open();
    const front = async () => { act(() => publishAppState("background")); act(() => publishAppState("active")); await settle(); };
    await pass(ACCESS_TTL_MS - 1);
    await front();
    expect(paths()).toEqual(START);
    await pass(2);
    act(() => publishAppState("background"));
    await settle();
    expect(paths()).toEqual(START);
    act(() => publishAppState("active"));
    await settle();
    expect(paths()).toEqual([...START, "GET /access/me"]);
  });
  it("uçuşta okuma varken ikinci okuma başlamaz", async () => {
    answer = () => new Promise(() => undefined);
    render(tree());
    act(() => access.refreshIfStale());
    act(() => access.refreshIfStale());
    expect(paths()).toEqual(["GET /access/me"]);
  });
  it("saatte bir internetten yenilenir", async () => {
    await open();
    await pass(ACCESS_RENEW_MS);
    expect(paths()).toEqual([...START, "POST /access/refresh"]);
  });
  it("iki yenilemenin yanıtı ters sırayla gelirse yeni olan kalır", async () => {
    const ui = await open();
    const late: ((v: unknown) => void)[] = [];
    answer = () => new Promise((r) => late.push(r));
    act(() => { void access.refresh(); void access.refresh(); });
    late[1](accessBody());
    await settle();
    late[0](accessBody({ locks: YARA }));
    await settle();
    expect(ui.getByText("açık")).toBeTruthy();
  });
  it("«Bilgiyi yenile» yeni hakkı hemen getirir", async () => {
    const ui = await open();
    answer = () => accessBody();
    await act(async () => { await access.refresh(); });
    expect(ui.getByText("açık")).toBeTruthy();
  });
});

describe("okunamayan bilgi", () => {
  it("hiç okunamadıysa her şey açık kalır, bir dakika sonra yeniden denenir", async () => {
    answer = () => ({ status: 500 });
    const ui = await open();
    expect(access).toMatchObject({ on: true, view: null, failed: true, loading: false });
    expect(ui.getByText("açık")).toBeTruthy();
    answer = () => accessBody({ locks: YARA });
    await pass(ACCESS_TTL_MS - 1);
    expect(calls).toHaveLength(2);
    await pass(1);
    expect(paths()).toEqual([...START, "GET /access/me"]);
    expect(access.failed).toBe(false);
    expect(ui.getByText("kilitli")).toBeTruthy();
  });
  it("yenileme düşerse eldeki bilgi korunur", async () => {
    const ui = await open();
    answer = () => ({ status: 503 });
    await act(async () => { await access.refresh(); });
    expect(access.failed).toBe(true);
    expect(ui.getByText("kilitli")).toBeTruthy();
  });
});

describe("hesap", () => {
  it("hesap değişince önceki hesabın bilgisi AYNI çizimde geçersiz; yenisi kendi kimliğiyle okunur, eskinin geç yanıtı yazılmaz", async () => {
    const ui = await open();
    const late: ((v: unknown) => void)[] = [];
    answer = () => new Promise((r) => late.push(r));
    act(() => void access.refresh()); // a'nın yenilemesi uçuşta
    mockSession = { email: "b@klinik.com", token: "jeton-b" };
    ui.rerender(tree());
    expect(ui.getByText("açık")).toBeTruthy();
    expect(calls.at(-1)).toEqual({ method: "GET", path: "/access/me", auth: "Bearer jeton-b" });
    await act(async () => { late[0](accessBody({ locks: YARA })); });
    await settle();
    expect(ui.getByText("açık")).toBeTruthy();
    answer = () => accessBody({ locks: YARA });
    await act(async () => { late[1](accessBody({ locks: YARA })); });
    await settle();
    expect(ui.getByText("kilitli")).toBeTruthy();
    expect(paths().slice(2)).toEqual(["POST /access/refresh", ...START]);
  });
  it("ilk okuma sürerken hesap değişirse eski hesabın ardıl yenilemesi başlamaz", async () => {
    const late: ((v: unknown) => void)[] = [];
    answer = () => new Promise((r) => late.push(r));
    const ui = await open();
    mockSession = { email: "b@klinik.com", token: "jeton-b" };
    ui.rerender(tree());
    late[0](accessBody({ locks: YARA }));
    await settle();
    expect(paths()).toEqual(["GET /access/me", "GET /access/me"]);
  });
  it("yeni hesabın okuması düşerse eskinin kilidi geri gelmez", async () => {
    const ui = await open();
    answer = () => ({ status: 500 });
    mockSession = { email: "b@klinik.com", token: "jeton-b" };
    ui.rerender(tree());
    await settle();
    expect(access).toMatchObject({ view: null, failed: true });
  });
  it("aynı hesabın belirteci tazelenince yeniden okunmaz, yeni belirteç kullanılır", async () => {
    const ui = await open();
    mockSession = { email: "A@klinik.com ", token: "jeton-a2" };
    ui.rerender(tree());
    await settle();
    expect(paths()).toEqual(START);
    expect(authHeaders().Authorization).toBe("Bearer jeton-a2");
  });
  it("çıkışta bilgi silinir: aynı hesap yeniden girince baştan okunur", async () => {
    const ui = await open();
    mockSession = null;
    ui.rerender(tree());
    await settle();
    expect(access).toMatchObject({ on: false, view: null });
    expect(authHeaders().Authorization).toBeUndefined();
    answer = () => new Promise(() => undefined);
    mockSession = { email: "a@klinik.com", token: "jeton-a" };
    ui.rerender(tree());
    expect(ui.getByText("açık")).toBeTruthy();
    expect(paths()).toEqual([...START, "GET /access/me"]);
  });
  it("yedek kimlik: abonelik okuması bitmemişken de istek hesabın belirtecini taşır; asıl belirteç gelince o geçer", async () => {
    await open();
    expect(calls.map((c) => c.auth)).toEqual(["Bearer jeton-a", "Bearer jeton-a"]);
    setAuthBearer("jeton-asil");
    expect(authHeaders().Authorization).toBe("Bearer jeton-asil");
    setAuthBearer(null);
    serviceConfig.apiBaseUrl = "https://baska.example/api"; // tanınmayan sunucuya kimlik gitmez
    expect(authHeaders().Authorization).toBeUndefined();
  });
});

describe("sunucunun reddi", () => {
  const refused = { status: 402, json: { detail: { code: "module_not_licensed", reason: "expired", module: "yara" } } };
  const serve = (locks: object) => { answer = (path) => (path.startsWith("/access/") ? accessBody({ locks }) : refused); };
  it.each([
    ["GET", () => apiGet("/is", null, { silent: true })],
    ["POST", () => apiPost("/is", {}, null, { silent: true })],
    ["DELETE", () => apiDelete("/is", null, { silent: true })],
  ])("%s reddi bilgiyi tazeler: açık görünen modül kapanır; art arda ret tek yenileme", async (_m, send) => {
    serve({});
    const ui = await open();
    expect(ui.getByText("açık")).toBeTruthy();
    serve(YARA);
    await pass(ACCESS_REFUSAL_GAP_MS);
    await act(async () => { await send(); await send(); });
    await settle();
    expect(paths().filter((p) => p === "POST /access/refresh")).toHaveLength(2);
    expect(ui.getByText("kilitli")).toBeTruthy();
  });
  it("anlık görüntü kilidi henüz söylemiyorken ret gelirse bilgi okunur ve kilit uygulanır", async () => {
    mockLive = { snapshot: {} };
    serve(YARA);
    const ui = await open();
    expect(calls).toEqual([]);
    await act(async () => { await apiPost("/is", {}, null, { silent: true }); });
    await settle();
    expect(paths()).toEqual(["POST /is", "POST /access/refresh"]);
    expect(calls[1].auth).toBe("Bearer jeton-a");
    expect([access.on, !!ui.queryByText("kilitli")]).toEqual([true, true]);
  });
  it("ret geldi ama kilit o arada kapandıysa hiçbir şey kilitlenmez, başlık eski hâlinde", async () => {
    mockLive = { snapshot: {} };
    answer = (path) => (path.startsWith("/access/") ? { lock: "off" } : refused);
    await open();
    await act(async () => { await apiPost("/is", {}, null, { silent: true }); });
    await settle();
    expect(access.on).toBe(false);
    expect(authHeaders().Authorization).toBeUndefined();
  });
  it("kodsuz 401 / 402 ve deponun kendi reddi yenileme başlatmaz", async () => {
    await open();
    await pass(ACCESS_REFUSAL_GAP_MS);
    answer = () => ({ status: 402, json: { detail: "Jeton hakkınız bitti." } });
    await act(async () => { await apiPost("/is", {}, null, { silent: true }); });
    answer = () => ({ status: 401, json: { kod: "eslestirilmemis", detail: "Bu cihaz eşleştirilmemiş" } });
    await act(async () => { await apiPost("/is", {}, null, { silent: true }); });
    expect(paths()).toEqual([...START, "POST /is", "POST /is"]);
    answer = () => refused;
    await act(async () => { await access.refresh(); });
    await settle();
    expect(paths().slice(4)).toEqual(["POST /access/refresh"]);
  });
});
