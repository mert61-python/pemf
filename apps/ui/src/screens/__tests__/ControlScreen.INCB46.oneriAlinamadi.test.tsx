// Author: mertaygn, cglrgrkn
/**
 * INC-B-46 (1) (Y728 · erken inceleme B:G7c GUV-1 / PLT-1) — Hazır ayar önerisi ALINAMAYINCA.
 * KUSUR: seçili çip YENİ hedefi, alanlar ESKİ hedefin dozunu gösteriyordu; ağ hatasında hiçbir ileti yoktu ve Başlat açılıyordu → seans B
 * hedefinin adıyla A'nın dozunda başlıyor, kayda öyle geçiyordu. KURAL: öneri alınamazsa (ağ / 8 sn / 5xx / dozsuz yanıt) seçim alanlardaki
 * dozun hedefine DÖNER, kalıcı satır "alınamadı, değişmedi" der; Başlat kilidi yine kalkar (kalıcı kilit yok).
 * INC-B-48 (3) (Y736 · erken inceleme B:G7d DG-2 / GUV-2 / PLT-1): istek uçuştayken yeni hedef için ELLE değer yazıldıysa seçim o hedefte KALIR
 * (eskiden B için yazılan doz A adıyla kayda geçiyor, satır "değerler değişmedi" diyordu) ve satır hangi alanların eski olduğunu söyler.
 * GERÇEK: ControlScreen + AppNavProvider. SAHTE: ağ · seans servisi · canlı veri · kimlik. (Gerçek apiClient hata kolları: …oneriHataKollari.)
 */
const mockApiPost = jest.fn();
const mockStart = jest.fn(async (..._a: unknown[]) => true);
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null), apiPost: (...a: unknown[]) => mockApiPost(...a), platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, error: null, lastError: () => null,
    startSession: (...a: unknown[]) => mockStart(...a), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(), benimse: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "online", mqtt: "online", stm: "online", espEtkin: false, patient: { name: "Boncuk" },
      activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      notifications: [], system: {}, sessions: [],
      coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: false, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0, objectTemp: 0, magneticMt: 0 })),
    },
    wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => {
  const deger = () => ({ operator: "Dr. X", operatorEmail: "v@x.com", operators: [] });
  return { useOperator: deger, useOperatorOptional: deger };
});
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { AppNavProvider } from "@/context/AppNavContext";
import { ControlScreen } from "@/screens/ControlScreen";

const A = "Eklem Ağrısı";
const B = "Enflamasyon Azaltma";
const C = "Kas Spazmı";
const Kabuk = ({ kontrol = true }: { kontrol?: boolean }) => (
  <AppNavProvider navigateTo={() => {}}>{kontrol ? <ControlScreen /> : null}</AppNavProvider>
);
const doz = (freq: number, duty: number, duration: number) =>
  ({ status: "success", parameters: { freq, duty, duration, intensity: 1.25, source: "literature_exact", evidence: "high" } });
type Ekran = ReturnType<typeof render>;
const hedef = async (u: Ekran, ad: string) => { await act(async () => { fireEvent.press(u.getByText(ad)); }); };
const yanitla = async (i: number, v: unknown) => { await act(async () => { cozucu[i](v); }); };
const yaz = async (u: Ekran, eski: string, yeni: string) => { await act(async () => { fireEvent.changeText(u.getByDisplayValue(eski), yeni); }); };
/** Kullanıcının gördüğü satır (hangi hedef alınamadı, hangisi seçili). */
const satir = (u: Ekran): string | null => {
  const s = u.queryByTestId("kontrol-oneri-alinamadi");
  return s === null ? null : String(s.props.children);
};
const KAYNAK = /^📖 Kaynak: .* bu hedefe özel doz/;
/** Hazır ayar'ın Başlat'ına basar → `/session/start`a giden hedef + doz (basılamıyorsa undefined). */
const baslat = async (u: Ekran) => {
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")); });
  return mockStart.mock.calls[mockStart.mock.calls.length - 1]?.[0];
};
let cozucu: ((v: unknown) => void)[] = [];

beforeEach(() => {
  cozucu = [];
  mockStart.mockClear();
  mockApiPost.mockReset();
  mockApiPost.mockImplementation((yol: string) => (yol === "/hardware/auto_preset" ? new Promise((c) => { cozucu.push(c); }) : Promise.resolve(null)));
});
/** Ekran açık, A'nın dozu (75 Hz / %40 / 30 dk) alanlarda. */
async function aYuklu(): Promise<Ekran> {
  const u = render(<Kabuk />);
  await act(async () => {});
  await hedef(u, A);
  await yanitla(0, doz(75, 40, 30));
  return u;
}

it.each([
  ["yanıt yok (ağ / zaman aşımı / 5xx → null)", null],
  ["dozsuz yanıt", { status: "success", parameters: {} }],
  ["parametresiz yanıt", { status: "error" }],
  ["eksik doz: yalnız frekans", { status: "success", parameters: { freq: 87 } }], // INC-B-48 (5) TD-4: her alan ayrı ölçülür
  ["eksik doz: süre yok", { status: "success", parameters: { freq: 87, duty: 47 } }],
  ["eksik doz: duty yok", { status: "success", parameters: { freq: 87, duration: 27 } }],
  ["eksik doz: frekans yok", { status: "success", parameters: { duty: 47, duration: 27 } }],
])("KRİTİK SIRA: A'nın dozu ekrandayken B istendi, %s → seçim A'ya DÖNER, satır söyler, seans A adıyla A dozunda başlar", async (_ad, yanit) => {
  const u = await aYuklu();
  await hedef(u, B);
  expect(satir(u)).toBeNull(); // istek uçuşta: henüz sonuç yok
  await yanitla(1, yanit);
  const s = satir(u) ?? "";
  expect(s).toContain(`"${B}" için literatür önerisi alınamadı`); // hangisi alınamadı
  expect(s).toContain(`"${A}" seçili`); // hangisi seçili kaldı
  expect(s).toMatch(/değişmedi/);
  expect(s).toContain(`Yeniden denemek için "${B}" hedefini`); // INC-B-48 (4): hangi hedefe dokunulacağı adıyla
  expect(await baslat(u)).toMatchObject({ targetCondition: A, frequency: 75, duty: 40, durationMinutes: 30 });
});

it("KRİTİK SIRA: B uçuştayken C istendi, C alınamadı → A'ya döner (B'ye değil); B'nin GEÇ yanıtı alanları ezmez", async () => {
  const u = await aYuklu();
  await hedef(u, B);
  await hedef(u, C);
  await yanitla(2, null);
  await yanitla(1, doz(87, 47, 27));
  expect(satir(u)).toContain(`"${C}"`);
  expect(satir(u)).toContain(`"${A}"`);
  expect(await baslat(u)).toMatchObject({ targetCondition: A, frequency: 75, duty: 40, durationMinutes: 30 });
});

it("KRİTİK SIRA: B uçuştayken ekrandan çıkılıp dönüldü, yinelenen istek de alınamadı → yine A (bellekteki dozun hedefi)", async () => {
  const u = await aYuklu();
  await hedef(u, B);
  for (const kontrol of [false, true]) {
    u.rerender(<Kabuk kontrol={kontrol} />);
    await act(async () => {});
  }
  expect(cozucu).toHaveLength(3);
  expect(await baslat(u)).toBeUndefined(); // INC-D-75 (1): yanıt gelene dek Başlat kilitli
  await yanitla(2, null);
  expect(satir(u)).toContain(`"${A}"`);
  expect(await baslat(u)).toMatchObject({ targetCondition: A, frequency: 75, duty: 40, durationMinutes: 30 });
});

it("KRİTİK SIRA (yanlış hedef): B uçuştayken B için ELLE değer yazıldı, istek düştü → seçim B'de KALIR, seans B adıyla; satır eski kalan alanları söyler", async () => {
  const u = await aYuklu();
  await hedef(u, B);
  await yaz(u, "75", "87");
  await yaz(u, "30", "12");
  await yanitla(1, null);
  const s = satir(u) ?? "";
  expect(s).toContain(`"${B}" için literatür önerisi alınamadı`);
  expect(s).toContain(`"${B}" seçili kaldı`);
  expect(s).toMatch(/yazdığınız değerler duruyor/);
  expect(s).toMatch(/yazmadığınız alanlar önceki değerinde/);
  expect(s).toContain(`Yeniden denemek için "${B}" hedefini`);
  expect(s).not.toMatch(/değişmedi/);
  expect(s).not.toContain(A);
  expect(u.queryByText(KAYNAK)).toBeNull(); // INC-A-6: kaynak / kanıt satırı yazılmaz
  expect(u.queryByText(/^Kanıt düzeyi/)).toBeNull();
  expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 87, duty: 40, durationMinutes: 12 });
});

it("KRİTİK: elle yazılmış hedefte satır yazmaya devam edince DURUR (hâlâ doğru); hedefe yeniden dokununca kalkar", async () => {
  const u = await aYuklu();
  await hedef(u, B);
  await yaz(u, "30", "12");
  await yanitla(1, null);
  await yaz(u, "75", "87");
  expect(satir(u) ?? "").toMatch(/yazmadığınız alanlar önceki değerinde/);
  await hedef(u, B);
  expect(satir(u)).toBeNull();
  await yanitla(2, doz(61, 33, 21));
  expect(satir(u)).toBeNull();
  expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 61, duty: 33, durationMinutes: 21 });
});

it("KRİTİK SIRA: B için elle yazıldı, yanıt gelmeden C istendi ve C alınamadı → B'ye döner (yazılan doz B'nin), A'ya değil", async () => {
  const u = await aYuklu();
  await hedef(u, B);
  await yaz(u, "75", "87");
  await hedef(u, C);
  await yanitla(2, null);
  const s = satir(u) ?? "";
  expect(s).toContain(`"${C}" için literatür önerisi alınamadı`);
  expect(s).toContain(`"${B}" seçili`);
  expect(s).toMatch(/hedef ve değerler değişmedi/); // C için elle değer yok: INC-B-46 (1) aynen
  expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 87, duty: 40, durationMinutes: 30 });
});

it("KRİTİK SIRA: B için elle yazıldı, ekrandan çıkılıp dönüldü, yinelenen istek düştü → yine B ve yazılan değer", async () => {
  const u = await aYuklu();
  await hedef(u, B);
  await yaz(u, "75", "87");
  for (const kontrol of [false, true]) {
    u.rerender(<Kabuk kontrol={kontrol} />);
    await act(async () => {});
  }
  await yanitla(2, null);
  expect(satir(u)).toContain(`"${B}" seçili kaldı`);
  expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 87, duty: 40, durationMinutes: 30 });
});

it("KRİTİK (EN): iki satır da İngilizcede aynı bilgiyi verir — hangi hedef alınamadı, hangisi seçili, neler eski, hangisine yeniden dokunulacak", async () => {
  const u = await aYuklu();
  try {
    await act(async () => { await i18n.changeLanguage("en"); });
    const [aEn, bEn] = [i18n.t("kontrol.hedef.eklemAgrisi"), i18n.t("kontrol.hedef.enflamasyonAzaltma")];
    expect(bEn).not.toBe(B);
    await hedef(u, bEn);
    await yanitla(1, null);
    expect(satir(u)).toContain(`recommendation for "${bEn}" could not be fetched`);
    expect(satir(u)).toContain(`values were not changed ("${aEn}" is selected)`);
    expect(satir(u)).toContain(`To try again, select "${bEn}" again`);
    await hedef(u, bEn);
    await yaz(u, "30", "12");
    await yanitla(2, null);
    expect(satir(u)).toContain(`"${bEn}" stays selected and the values you entered are kept`);
    expect(satir(u)).toContain("did not edit still have their previous values");
    expect(satir(u)).toContain(`To try again, select "${bEn}" again`);
    expect(satir(u)).not.toContain(aEn);
  } finally {
    await act(async () => { await i18n.changeLanguage("tr"); });
  }
});

it("KARŞIT (INC-B-46 (1) aynen): elle değer B istenmeden ÖNCE A için yazılmıştı → B alınamayınca A'ya döner, A'nın değeri durur", async () => {
  const u = await aYuklu();
  await yaz(u, "30", "12");
  await hedef(u, B);
  await yanitla(1, null);
  expect(satir(u) ?? "").toMatch(/hedef ve değerler değişmedi/);
  expect(satir(u)).toContain(`"${A}" seçili`);
  expect(await baslat(u)).toMatchObject({ targetCondition: A, frequency: 75, duty: 40, durationMinutes: 12 });
});

it("INC-B-48 (1): dozlu yanıtta `source` alanı YOK (öğreticinin örnek yanıtı gibi) → doz uygulanır, kaynak / kanıt satırı çizilmez", async () => {
  const u = await aYuklu();
  expect(u.queryByText(KAYNAK)).not.toBeNull(); // önceki hedefin satırı
  await hedef(u, B);
  await yanitla(1, { status: "success", parameters: { freq: 87, duty: 47, duration: 27 } });
  expect(satir(u)).toBeNull();
  expect(u.queryByText(/Kaynak:|literatür protokolü yok|^Kanıt düzeyi/)).toBeNull();
  expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 87, duty: 47, durationMinutes: 27 });
});

it("KRİTİK: satır eskimez — yeniden denenince (istek uçuşta + başarılı) ve elle değişince kalkar; başarılı yanıt B'yi B dozuyla seçer", async () => {
  const u = await aYuklu();
  await hedef(u, B);
  await yanitla(1, null);
  await yaz(u, "30", "12"); // "değerler değişmedi" artık doğru değil
  expect(satir(u)).toBeNull();
  await hedef(u, B);
  await yanitla(2, null);
  expect(satir(u)).not.toBeNull();
  await hedef(u, B);
  expect(satir(u)).toBeNull();
  await yanitla(3, doz(87, 47, 27));
  expect(satir(u)).toBeNull();
  expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 87, duty: 47, durationMinutes: 27 });
});
