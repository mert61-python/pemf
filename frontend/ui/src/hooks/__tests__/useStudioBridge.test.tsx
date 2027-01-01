// Author: mertaygn, cglrgrkn
/**
 * Y812 (2.4.5) — Simülasyon sayfasının istekleri uygulamada (`useStudioBridge`): Elmer isteği uygulamanın kimlikli istemcisiyle gider,
 * sunucunun gerekçesi sayfaya aynen döner, uçları olmayan eski sunucu `yok` der; iki kayıt saklanır; kaynak uygulamanın dışında açılır.
 * GERÇEK: `apiClient` (sahte fetch), `studioBridge`, AsyncStorage sahtesi, i18n.
 */
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api", apiToken: "gizli-anahtar" } }));
const mockSave = jest.fn();
jest.mock("@/services/studioFiles", () => ({ saveStudioFile: (...a: unknown[]) => mockSave(...a) }));
const mockToast = jest.fn();
jest.mock("@/services/toastBridge", () => ({ ...jest.requireActual("@/services/toastBridge"), emitToast: (...a: unknown[]) => mockToast(...a) }));

import { Linking, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderHook } from "@testing-library/react-native";
import i18n from "i18next";
import { useStudioBridge } from "@/hooks/useStudioBridge";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const BASE = "http://192.168.1.5:8000";
const ID = "0123456789abcdef0123456789abcdef";
const page = { onHeight: jest.fn(), onHold: jest.fn(), onTop: jest.fn(), onShow: jest.fn(), onPlace: jest.fn() };
let answer: { status: number; body?: unknown } | Error;
let requests: { url: string; method: string; body?: string; headers: Record<string, string> }[];
const realFetch = globalThis.fetch;

beforeEach(async () => {
  jest.clearAllMocks();
  account = "hesap:a@x.com";
  await AsyncStorage.clear();
  answer = { status: 200, body: { durum: "yok" } };
  requests = [];
  globalThis.fetch = jest.fn(async (url: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}) => {
    requests.push({ url: String(url), method: init.method ?? "GET", body: init.body, headers: { ...init.headers } });
    if (answer instanceof Error) throw answer;
    const { status, body } = answer;
    return { ok: status < 400, status, headers: { get: () => null }, text: async () => JSON.stringify(body) ?? "", json: async () => { if (body === undefined) throw new Error("gövde yok"); return body; } };
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

let account = "hesap:a@x.com";
const hook = () => renderHook(() => useStudioBridge(page, account)).result.current;
/** İletiyi verir, sayfaya giden yanıtları (varsa) döndürür. */
async function say(message: object): Promise<Record<string, unknown>[]> {
  const replies: Record<string, unknown>[] = [];
  const receive = hook();
  await act(async () => {
    receive(JSON.stringify(message), (m) => replies.push(JSON.parse(m)));
    // Numaralı ileti yanıt bekler (ağ hatasında istemci 400 ms sonra bir kez daha dener).
    for (let i = 0; i < ("no" in message ? 200 : 1) && !replies.length; i++) await new Promise((r) => setTimeout(r, 5));
  });
  return replies;
}
const elmer = (is: string, extra: object = {}) => say({ tur: "pemf.studio.elmer", no: 9, is, ...extra });

describe("Elmer", () => {
  it("istek uygulamanın adresine ve kimliğiyle gider, yanıt aynen döner; kimlik sayfaya geçmez", async () => {
    const replies = await elmer("durum");
    expect(requests.map((r) => [r.method, r.url])).toEqual([["GET", `${BASE}/api/simulation/elmer`]]);
    expect(JSON.stringify(requests[0].headers)).toContain("gizli-anahtar");
    expect(replies).toEqual([{ tur: "pemf.studio.yanit", no: 9, tamam: true, veri: { durum: "yok" } }]);
    const size = { length: 300, height: 160, coil: "reference" };
    answer = { status: 202, body: { id: ID } };
    expect((await elmer("hesapla", { olcu: size }))[0].veri).toEqual({ id: ID });
    expect([requests[1].method, requests[1].url, JSON.parse(requests[1].body!)]).toEqual(["POST", `${BASE}/api/simulation/cat-runs`, size]);
    await elmer("indir");
    expect([requests[2].method, requests[2].url]).toEqual(["POST", `${BASE}/api/simulation/elmer/download`]);
    await elmer("hesapIptal", { id: ID });
    expect([requests[3].method, requests[3].url]).toEqual(["DELETE", `${BASE}/api/simulation/cat-runs/${ID}`]);
  });

  it("sunucunun gerekçesi sayfaya aynen gider; gerekçe yoksa ne yapılacağını söyleyen metin", async () => {
    answer = { status: 409, body: { detail: "Seans sürüyor. Bitince yeniden deneyin." } };
    for (const reply of [await elmer("indir"), await elmer("kaldir")]) {
      expect(reply).toEqual([{ tur: "pemf.studio.yanit", no: 9, tamam: false, kod: "409", ileti: "Seans sürüyor. Bitince yeniden deneyin." }]);
    }
    answer = { status: 500, body: { detail: { a: 1 } } };
    expect((await elmer("kaldir"))[0]).toMatchObject({ kod: "500", ileti: T("dema.elmerIstekBasarisiz") });
    answer = { status: 500 };
    expect((await elmer("kaldir"))[0]).toMatchObject({ kod: "500", ileti: T("dema.elmerIstekBasarisiz") });
    answer = new Error("ağ yok");
    expect((await elmer("durum"))[0]).toMatchObject({ kod: "baglanti", ileti: T("dema.elmerIstekBasarisiz") });
    expect(T("dema.elmerIstekBasarisiz")).not.toBe("dema.elmerIstekBasarisiz");
    expect(mockToast).not.toHaveBeenCalled(); // hatayı sayfa gösterir, uygulama ayrıca bildirim çıkarmaz
  });

  it("uçları olmayan eski sunucu `yok`; bitmiş hesabın 404'ü kendi metniyle", async () => {
    answer = { status: 404, body: { detail: "Not Found" } };
    expect((await elmer("durum"))[0]).toMatchObject({ tamam: false, kod: "yok" });
    answer = { status: 404 };
    expect((await elmer("durum"))[0]).toMatchObject({ kod: "yok" });
    answer = { status: 404, body: { detail: "Bu hesap artık yok." } };
    expect((await elmer("hesap", { id: ID }))[0]).toMatchObject({ kod: "404", ileti: "Bu hesap artık yok." });
  });

  it("sınır dışı ölçü sunucuya gitmez, sayfa sınırları öğrenir", async () => {
    expect((await elmer("hesapla", { olcu: { length: 9000, height: 160, coil: "reference" } }))[0]).toMatchObject({ kod: "sinir", ileti: T("dema.olcuSiniri") });
    expect((await elmer("hesaplaKedi", { bicim: { scale: [9, 1, 1], shift: [0, 0] } }))[0]).toMatchObject({ kod: "sinir", ileti: T("dema.bicimSiniri") });
    expect(T("dema.bicimSiniri")).not.toBe("dema.bicimSiniri");
    expect(requests).toHaveLength(0);
  });
});

describe("dosya", () => {
  const file = { tur: "pemf.studio.dosya", no: 2, ad: "harita.png", mime: "image/png", kodlama: "base64", veri: "AAAA" };
  const os = Platform.OS;
  afterEach(() => { Platform.OS = os; });

  it("bilgisayarda 'indirme başladı' der; telefonda paylaşım sayfası yeter", async () => {
    mockSave.mockResolvedValue(true);
    Platform.OS = "web";
    expect(await say(file)).toEqual([{ tur: "pemf.studio.yanit", no: 2, tamam: true, veri: null }]);
    expect(mockSave).toHaveBeenCalledWith({ name: "harita.png", mime: "image/png", base64: true, data: "AAAA" });
    expect(mockToast.mock.calls).toEqual([[T("seans.indir.baslatildi", { safeName: "harita.png" }), "success"]]);
    mockToast.mockClear();
    Platform.OS = "android";
    expect((await say(file))[0].tamam).toBe(true);
    expect(mockToast).not.toHaveBeenCalled();
  });

  it("kaydedilemeyen ve tanınmayan dosya sayfaya söylenir", async () => {
    mockSave.mockResolvedValue(false);
    expect((await say(file))[0]).toMatchObject({ tamam: false, kod: "dosya", ileti: T("dema.dosyaKaydedilemedi") });
    mockSave.mockClear();
    expect((await say({ ...file, mime: "text/html" }))[0]).toMatchObject({ kod: "sinir", ileti: T("dema.dosyaKaydedilemedi") });
    expect(mockSave).not.toHaveBeenCalled();
  });
});

describe("kayıt, bağlantı, sayfa", () => {
  it("iki kayıt saklanır ve geri okunur; uygulamanın başka kaydı sayfaya geçmez", async () => {
    await AsyncStorage.setItem("pemf_api_token", "gizli");
    expect((await say({ tur: "pemf.studio.depo", is: "oku", no: 1 }))[0].veri).toEqual({});
    await say({ tur: "pemf.studio.depo", is: "yaz", anahtar: "pemf-puzzle-v1", deger: '{"gun":1}' });
    expect(await AsyncStorage.getItem("pemf.studio.hesap:a@x.com/pemf-puzzle-v1")).toBe('{"gun":1}');
    expect((await say({ tur: "pemf.studio.depo", is: "oku", no: 1 }))[0].veri).toEqual({ "pemf-puzzle-v1": '{"gun":1}' });
  });

  const RECENT = "pemf-recent-v2";
  const write = (deger: string) => say({ tur: "pemf.studio.depo", is: "yaz", anahtar: RECENT, deger });
  const read = async () => (await say({ tur: "pemf.studio.depo", is: "oku", no: 1 }))[0];

  it("KRİTİK gizlilik: son projeler hesabındır: başka hesap ve hesapsız kullanım görmez, aynı hesap dönünce kendi listesini bulur", async () => {
    await write('[{"ad":"Mia Yılmaz"}]');
    account = "hesap:b@x.com";
    expect((await read()).veri).toEqual({});
    await write('[{"ad":"B"}]');
    account = "hesap:";
    expect((await read()).veri).toEqual({});
    await write('[{"ad":"hesapsız"}]');
    account = "hesap:a@x.com";
    const reply = await read();
    expect(reply.veri).toEqual({ [RECENT]: '[{"ad":"Mia Yılmaz"}]' });
    expect(JSON.stringify(reply)).not.toContain("a@x.com"); // hesabın kimliği sayfaya geçmez
    account = "hesap:";
    expect((await read()).veri).toEqual({ [RECENT]: '[{"ad":"hesapsız"}]' });
  });

  it("KRİTİK gizlilik: hesaba ayrılmadan önceki ortak liste kimseye gösterilmez ve silinir; silinemezse de gösterilmez", async () => {
    await AsyncStorage.setItem(`pemf.studio.${RECENT}`, '[{"ad":"eski hesap"}]');
    jest.spyOn(AsyncStorage, "multiRemove").mockRejectedValueOnce(new Error("kilitli"));
    expect((await read()).veri).toEqual({});
    expect(await AsyncStorage.getItem(`pemf.studio.${RECENT}`)).not.toBeNull();
    expect((await read()).veri).toEqual({});
    expect(await AsyncStorage.getItem(`pemf.studio.${RECENT}`)).toBeNull();
  });

  it("KRİTİK SIRA: hesap değişirken eski sayfadan geç gelen kayıt yeni hesaba yazılmaz", async () => {
    const eski = hook(); // A'nın sayfası
    account = "hesap:b@x.com";
    await act(async () => { eski(JSON.stringify({ tur: "pemf.studio.depo", is: "yaz", anahtar: RECENT, deger: '[{"ad":"Mia"}]' }), () => {}); });
    expect((await read()).veri).toEqual({});
  });

  it("KRİTİK SIRA: oturum geç gelirse (aynı ekran) yazılan kayıt gelen hesabındır", async () => {
    const h = renderHook(({ kim }: { kim: string }) => useStudioBridge(page, kim), { initialProps: { kim: "hesap:" } });
    h.rerender({ kim: "hesap:b@x.com" });
    await act(async () => { h.result.current(JSON.stringify({ tur: "pemf.studio.depo", is: "yaz", anahtar: RECENT, deger: "[1]" }), () => {}); });
    account = "hesap:";
    expect((await read()).veri).toEqual({});
    account = "hesap:b@x.com";
    expect((await read()).veri).toEqual({ [RECENT]: "[1]" });
  });

  it("depo okunamaz / yazılamazsa sayfa boş listeyle açılır, hata çıkmaz", async () => {
    jest.spyOn(AsyncStorage, "multiGet").mockRejectedValueOnce(new Error("bozuk"));
    expect((await say({ tur: "pemf.studio.depo", is: "oku", no: 1 }))[0].veri).toEqual({});
    jest.spyOn(AsyncStorage, "setItem").mockRejectedValueOnce(new Error("dolu"));
    expect(await say({ tur: "pemf.studio.depo", is: "yaz", anahtar: "pemf-recent-v2", deger: "[]" })).toEqual([]);
  });

  it("bilimsel kaynak uygulamanın dışında açılır; açılamazsa söylenir", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true as never);
    await say({ tur: "pemf.studio.baglanti", kimlik: "cc-by-4" });
    await say({ tur: "pemf.studio.baglanti", kimlik: "studio-license" }); // listede yok: lisans sayfanın içinde
    expect(open.mock.calls).toEqual([["https://creativecommons.org/licenses/by/4.0/"]]);
    expect(mockToast).not.toHaveBeenCalled();
    open.mockRejectedValueOnce(new Error("tarayıcı yok"));
    await say({ tur: "pemf.studio.baglanti", kimlik: "cc-by-4" });
    expect(mockToast.mock.calls).toEqual([[T("dema.baglantiAcilamadi"), "error"]]);
  });

  it("sayfa boyu ve parmak ekrana iletilir; başa dönüş yalnız istenince; tanınmayan ileti hiçbir şey yapmaz", async () => {
    await say({ tur: "pemf.studio.sayfa", yukseklik: 1500 });
    expect([page.onHeight.mock.calls, page.onTop.mock.calls.length]).toEqual([[[1500]], 0]);
    await say({ tur: "pemf.studio.sayfa", yukseklik: 900, basa: true });
    expect(page.onTop).toHaveBeenCalledTimes(1);
    expect(page.onShow).not.toHaveBeenCalled();
    await say({ tur: "pemf.studio.sayfa", yukseklik: 2000, yer: 1200, boy: 48 });
    expect([page.onHeight.mock.lastCall, page.onShow.mock.calls, page.onTop.mock.calls.length]).toEqual([[2000], [[{ top: 1200, height: 48 }]], 1]);
    await say({ tur: "pemf.studio.konum", ic: true });
    await say({ tur: "pemf.studio.konum", ic: false });
    expect(page.onPlace.mock.calls).toEqual([[true], [false]]);
    await say({ tur: "pemf.studio.dokunus", tut: true });
    await say({ tur: "pemf.studio.dokunus", tut: false });
    expect(page.onHold.mock.calls).toEqual([[true], [false]]);
    expect(await say({ tur: "pemf.ikiz.komut", bobin: 1 })).toEqual([]);
    expect(requests).toHaveLength(0);
  });
});
