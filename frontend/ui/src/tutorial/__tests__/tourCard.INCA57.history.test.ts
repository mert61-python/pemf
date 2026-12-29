// Author: mertaygn, cglrgrkn
/**
 * INC-A-57 — tanıtımın ÖRNEK SEANS KAYDI gerçek ucun alan adlarını taşır: Geçmiş satırı, seans ayrıntısı, hasta sayfası ve istatistik tanıtımda
 * boş / bozuk satır göstermez. Alan adlarının sunucu kaynağıyla karşılaştırması: `backend/server/tests/test_INC_A57_tour_history_fields.py`.
 * Not, silme ve hasta düzenleme yalnız ÖRNEK kayda işler; gerçek kimlik verilirse geçit `ret` der (gerçek kayıt değişmez).
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", websocketUrl: "ws://x" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));

import { ORNEK_HASTA_KIMLIGI, TANITIM_SEANS_KIMLIGI, tanitimDeposu, tanitimSaatiniKur } from "@/tutorial/tourCard";
import { apiGet, apiPost } from "@/services/apiClient";

type Satir = Record<string, unknown> & { id: number };
const fetchMock = jest.fn(async (_u: string) => new Response(JSON.stringify([{ id: 12, gercek: true }]), { status: 200 }));
const DIL = { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" };
/** Yerel 24.12.2026 14:05:09 */
const BASLANGIC = new Date(2026, 11, 24, 14, 5, 9).getTime();
let simdi = BASLANGIC;

beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(() => {
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  fetchMock.mockClear();
  simdi = BASLANGIC;
  tanitimSaatiniKur(() => simdi);
  tanitimDeposu.kapat("kullanici");
  tanitimDeposu.ac(null, DIL);
});
afterAll(() => tanitimSaatiniKur(null));

const gecmis = (sorgu = "") => apiGet<Satir[]>(`/history/${sorgu}`, []);
async function seans(sureDk: number, gecenMs: number, ad = "Pamuk") {
  await apiPost("/session/start", { patient_name: ad, mode: "Otomatik", frequency: 50, intensity: 1, duration_minutes: sureDk }, null);
  simdi += gecenMs;
  await apiPost("/session/stop", {}, null);
}

describe("örnek kaydın alanları", () => {
  it("KRİTİK: erken durdurulan seans — tarih, saat, süre, tür ve durum gerçek uçtaki adlarla", async () => {
    await seans(20, 3 * 60_000 + 7_000);
    expect(await gecmis("?limit=30")).toEqual([
      {
        id: -2, session_date: "2026-12-24", start_time: "14:05:09", end_time: "14:08:16", duration_minutes: 3, treatment_duration: "20", treatment_mode: "Otomatik",
        frequency_hz: 50, intensity_mt: 1, patient_name: "Pamuk", patient_species: "Kedi", patient_notes: "", session_status: "stopped", operator_email: null,
      },
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("süresi dolan seans `completed`; bitişi süresini AŞMAZ (geç durdurma süreyi uzatmaz)", async () => {
    await seans(5, 9 * 60_000);
    expect((await gecmis())[0]).toMatchObject({ end_time: "14:10:09", duration_minutes: 5, session_status: "completed" });
  });

  it("KRİTİK (INC-A-76 (7)): biten seansa ikinci Durdur (çift dokunuş) yine 'durdu' yanıtı alır; ikinci kayıt yazılmaz, bitiş saati değişmez", async () => {
    await seans(20, 3 * 60_000);
    const [once, kayitlar] = [tanitimDeposu.durum(), await gecmis()];
    simdi += 60_000;
    expect(await apiPost("/session/stop", {}, null)).toMatchObject({ status: "success", tanitim: true });
    expect([tanitimDeposu.durum() === once, await gecmis()]).toEqual([true, kayitlar]);
    expect(kayitlar).toHaveLength(1);
  });
});

describe("liste, sayfalama ve istatistik", () => {
  it("yeni kayıt önce; `limit` ve `cursor` (son satırın kimliği) sonraki sayfayı verir, sonunda boş", async () => {
    for (const ad of ["bir", "iki", "üç"]) await seans(5, 60_000, ad);
    const adlar = (l: Satir[]) => l.map((s) => s.patient_name);
    const ilk = await gecmis("?limit=2");
    expect(adlar(ilk)).toEqual(["üç", "iki"]);
    const sonraki = await gecmis(`?limit=2&cursor=${ilk[1].id}`);
    expect(adlar(sonraki)).toEqual(["bir"]);
    expect(await gecmis(`?limit=2&cursor=${sonraki[0].id}`)).toEqual([]);
    expect(await apiGet("/history/statistics", null)).toEqual({ total_sessions: 3 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("bölüm sahnesi: Geçmiş boşsa dünün bitmiş örnek seansı; doluysa eklenmez, tanıtım kapalıyken etkisiz", async () => {
    tanitimDeposu.ornekGecmisEkle();
    tanitimDeposu.ornekGecmisEkle();
    const l = await gecmis();
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ patient_name: "Pamuk", patient_species: "Kedi", session_date: "2026-12-23", session_status: "completed", duration_minutes: 20 });
    expect(l[0].id).toBeLessThan(0);
    await seans(5, 60_000, "iki");
    tanitimDeposu.ornekGecmisEkle(); // kullanıcının yaptığı örnek seans silinmez
    expect((await gecmis()).map((x) => x.patient_name)).toEqual(["iki", "Pamuk"]);
    tanitimDeposu.kapat("kullanici");
    tanitimDeposu.ornekGecmisEkle();
    expect(tanitimDeposu.durum().biten).toEqual([]);
  });
});

describe("ayrıntı, not, silme — yalnız örnek kayıt", () => {
  it("ayrıntı kaydın kendisi; sensör örneği UYDURULMAZ; silinmiş örnek kayıt null", async () => {
    await seans(5, 60_000);
    const [s] = await gecmis();
    expect(await apiGet(`/history/${s.id}/details`, "yedek")).toEqual({ session: { ...s, started_epoch: BASLANGIC / 1000 }, coil_runs: [], sensor_samples: [] });
    expect(await apiPost("/history/delete", { session_id: s.id }, null)).toMatchObject({ status: "success", tanitim: true });
    expect(await gecmis()).toEqual([]);
    expect(await apiGet(`/history/${s.id}/details`, "yedek")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("GK6 YENİ-C9: süren seansın kimliği seans bitince son biten örneği verir (Seans ekranının satırı); sürerken kayıt yok", async () => {
    await seans(5, 60_000, "bir");
    await seans(5, 60_000, "iki");
    const son = () => apiGet<{ session: Satir } | null>(`/history/${TANITIM_SEANS_KIMLIGI}/details`, null);
    expect((await son())?.session.patient_name).toBe("iki");
    await apiPost("/session/start", { patient_name: "üç", duration_minutes: 5 }, null);
    expect(await son()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("not yalnız o kayda yazılır", async () => {
    await seans(5, 60_000, "bir");
    await seans(5, 60_000, "iki");
    const [, bir] = await gecmis();
    await apiPost("/session/notes", { notes: "son seans" }, null);
    await apiPost("/history/update_notes", { session_id: bir.id, notes: "sakin" }, null);
    expect((await gecmis()).map((s) => [s.patient_name, s.patient_notes])).toEqual([["iki", "son seans"], ["bir", "sakin"]]);
    await apiPost("/history/update_notes", { session_id: bir.id }, null);
    expect((await gecmis())[1].patient_notes).toBe("");
  });

  it("KRİTİK: GERÇEK kaydın notu / silinmesi tanıtımda ret — ağa da gitmez, örnek kayıt da değişmez; ayrıntısı yalnız okunur", async () => {
    await seans(5, 60_000);
    const once = await gecmis();
    for (const yol of ["/history/update_notes", "/history/delete"]) expect(await apiPost(yol, { session_id: 12, notes: "x" }, null)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await gecmis()).toEqual(once);
    await apiGet("/history/12/details", null);
    expect(fetchMock.mock.calls.map(([u]) => u)).toEqual(["http://127.0.0.1:8000/api/history/12/details"]);
  });
});

describe("hasta düzenleme ve hazır ayar", () => {
  it("düzenlemede yalnız gönderilen alan değişir, yeni hasta EKLENMEZ; ekleme ve düzenleme kimlik döndürür", async () => {
    const eklenen = await apiPost<{ patient_id?: string }>("/patients", { name: "Tekir", species: "Kedi", breed: "Van", owner_name: "Ayşe" }, {});
    expect(String(eklenen.patient_id)).toMatch(/^tanitim-hasta-/);
    expect(await apiPost("/patients", { id: eklenen.patient_id, species: "Köpek" }, null)).toEqual({ status: "success", tanitim: true, patient_id: eklenen.patient_id });
    await apiPost("/patients", { id: ORNEK_HASTA_KIMLIGI, name: "Boncuk", breed: "Tekir", owner: "Ali" }, null);
    const { data } = await apiGet<{ data: unknown[] }>("/patients", { data: [] });
    expect(data).toEqual([
      { id: eklenen.patient_id, name: "Tekir", species: "Köpek", breed: "Van", owner: "Ayşe", operator_email: null },
      { id: ORNEK_HASTA_KIMLIGI, name: "Boncuk", species: "Kedi", breed: "Tekir", owner: "Ali", operator_email: null },
    ]);
  });

  it("hazır ayar önerisi örnek değer; literatür kaynağı / kanıt düzeyi İDDİA EDİLMEZ", async () => {
    const r = await apiPost<Record<string, unknown>>("/hardware/auto_preset", { target_condition: "Kas Spazmı" }, {});
    expect(r).toEqual({ status: "success", tanitim: true, parameters: { freq: 50, duty: 25, duration: 20, intensity: 1 } });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
