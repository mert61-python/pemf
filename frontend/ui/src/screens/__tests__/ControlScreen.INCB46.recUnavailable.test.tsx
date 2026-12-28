// Author: mertaygn, cglrgrkn
/**
 * INC-B-46 (1) (Y728 · erken inceleme B:G7c GUV-1 / PLT-1) — Hazır ayar önerisi ALINAMAYINCA.
 * KUSUR: seçili çip YENİ hedefi, alanlar ESKİ hedefin dozunu gösteriyordu; ağ hatasında hiçbir ileti yoktu ve Başlat açılıyordu → seans B
 * hedefinin adıyla A'nın dozunda başlıyor, kayda öyle geçiyordu. KURAL: öneri alınamazsa (ağ / 8 sn / 5xx / dozsuz yanıt) seçim alanlardaki
 * dozun hedefine DÖNER, kalıcı satır "alınamadı, değişmedi" der; Başlat kilidi yine kalkar (kalıcı kilit yok).
 * INC-B-48 (3) (Y736 · erken inceleme B:G7d DG-2 / GUV-2 / PLT-1): istek uçuştayken yeni hedef için ELLE değer yazıldıysa seçim o hedefte KALIR
 * (eskiden B için yazılan doz A adıyla kayda geçiyor, satır "değerler değişmedi" diyordu) ve satır hangi alanların eski olduğunu söyler.
 * DA-03 / DA-04 / DA-06 (2.4.4 · INC-B-47, INC-B-49, INC-B-50): "yazmadığınız alanlar önceki değerinde" bilgisi yeniden denemede ve ekrandan
 * çıkıp dönünce KAYBOLMAZ · önerisi alınamayan hedef elle dozla seçilebilir (yazılana dek Başlat kapalı) · "literatür protokolü yok" uyarısı ilk
 * elle değişimde silinmez.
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
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { AppNavProvider } from "@/context/AppNavContext";
import { ControlScreen } from "@/screens/ControlScreen";
import { targetButton, textOf } from "./controlScreenKit";

const A = "Eklem Ağrısı";
const B = "Enflamasyon Azaltma";
const C = "Kas Spazmı";
const Kabuk = ({ kontrol = true }: { kontrol?: boolean }) => (
  <AppNavProvider navigateTo={() => {}}>{kontrol ? <ControlScreen /> : null}</AppNavProvider>
);
const doz = (freq: number, duty: number, duration: number) =>
  ({ status: "success", parameters: { freq, duty, duration, intensity: 1.25, source: "literature_exact", evidence: "high" } });
type Ekran = ReturnType<typeof render>;
const hedef = async (u: Ekran, ad: string) => { await act(async () => { fireEvent.press(targetButton(u, ad)); }); };
const yanitla = async (i: number, v: unknown) => { await act(async () => { cozucu[i](v); }); };
const yaz = async (u: Ekran, eski: string, yeni: string) => { await act(async () => { fireEvent.changeText(u.getByDisplayValue(eski), yeni); }); };
/** Kullanıcının gördüğü satır (hangi hedef alınamadı, hangisi seçili). */
const satir = (u: Ekran): string | null => {
  const s = u.queryByTestId("kontrol-oneri-alinamadi");
  return textOf(s);
};
const KAYNAK = /^Kaynak: .* bu hedefe özel doz/;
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
  expect(s).toContain(`"${B}" seçili kaldı`);
  expect(s).toMatch(/bu hedefte yazmadığınız alanlar önceki değerinde/); // DA-03: B'nin önerisi de alınmamıştı → duty ve süre A'nın dozu
  expect(s).not.toMatch(/değişmedi/);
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

const elleSec = async (u: Ekran) => { await act(async () => { fireEvent.press(u.getByTestId("kontrol-oneri-elle-sec")); }); };
const GENEL = /literatür protokolü yok/;
const genelDoz = (freq: number, duty: number, duration: number) =>
  ({ status: "success", parameters: { freq, duty, duration, intensity: 1.25, source: "default_wellness" } });
const cikDon = async (u: Ekran) => {
  for (const kontrol of [false, true]) {
    u.rerender(<Kabuk kontrol={kontrol} />);
    await act(async () => {});
  }
};

describe("DA-03 — yarısı elle yazılmış hedefin uyarısı", () => {
  it("KRİTİK SIRA: B için elle yazıldı, istek düştü; B'ye yeniden dokunuldu, yine düştü → 'yazmadığınız alanlar önceki değerinde' DURUR, metin yeniden dokunmanın yazılanı sileceğini söyler", async () => {
    const u = await aYuklu();
    await hedef(u, B);
    await yaz(u, "30", "12");
    await yanitla(1, null);
    expect(satir(u)).toMatch(/öneri gelirse yazdığınız değerlerin yerine geçer/);
    await hedef(u, B);
    await yanitla(2, null);
    expect(satir(u)).toMatch(/yazmadığınız alanlar önceki değerinde/);
    expect(satir(u)).not.toMatch(/değişmedi/); // KUSUR: elle listesi istekte boşalıyordu
    expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 75, duty: 40, durationMinutes: 12 });
  });

  it("KRİTİK SIRA: önceki hedefte yazılan alanlar yeni hedef için yazılmış sayılmaz → uyarı durur", async () => {
    const u = await aYuklu();
    await yaz(u, "75", "76"); // A için
    await yaz(u, "40", "41"); // A için
    await hedef(u, B);
    await yaz(u, "30", "12"); // B için yazılan TEK alan
    await yanitla(1, null);
    await hedef(u, B);
    await yanitla(2, null);
    expect(satir(u)).toMatch(/yazmadığınız alanlar önceki değerinde/);
    expect(satir(u)).not.toMatch(/değişmedi/);
  });

  it("cihaza giden üç alan da yazılınca uyarı kalkar; sonraki başarısız denemede 'değişmedi' satırı", async () => {
    const u = await aYuklu();
    await hedef(u, B);
    await yaz(u, "30", "12");
    await yanitla(1, null);
    await yaz(u, "75", "87");
    expect(satir(u)).not.toBeNull();
    await yaz(u, "40", "47");
    expect(satir(u)).toBeNull();
    await hedef(u, B);
    await yanitla(2, null);
    expect(satir(u)).toMatch(/hedef ve değerler değişmedi/);
    expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 87, duty: 47, durationMinutes: 12 });
  });

  it("KRİTİK SIRA (GUV-2): B uçuştayken yalnız 'Yoğunluk (kayıt)' yazıldı, istek düştü → doz ve seçim A'nın; yazılan yoğunluk A'nın kaydına geçmez", async () => {
    const u = await aYuklu();
    await hedef(u, B);
    await yaz(u, "1,25", "3");
    await yanitla(1, null);
    expect(satir(u)).toMatch(/hedef ve değerler değişmedi/);
    expect(await baslat(u)).toMatchObject({ targetCondition: A, frequency: 75, duty: 40, durationMinutes: 30, intensity: 1.25 });
  });

  it("KARŞIT: yoğunluk B istenmeden ÖNCE A için yazılmıştı → B düşünce A'nın yazılan yoğunluğu durur; satır A'yı söyler", async () => {
    const u = await aYuklu();
    await yaz(u, "1,25", "3");
    await hedef(u, B);
    await yanitla(1, null);
    expect(await baslat(u)).toMatchObject({ targetCondition: A, intensity: 3 });
  });

  it("KRİTİK SIRA: B uçuştayken yoğunluk + frekans yazıldı, B düştü, sonra C düştü → B, yazılan ikisiyle", async () => {
    const u = await aYuklu();
    await hedef(u, B);
    await yaz(u, "1,25", "3");
    await yaz(u, "75", "87");
    await yanitla(1, null);
    await hedef(u, C);
    await yaz(u, "3", "4");
    await yanitla(2, null);
    expect(satir(u)).toContain(`"${B}" seçili kaldı`);
    expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 87, duty: 40, intensity: 3 });
  });

  it("geç öneri: B uçuştayken yazılan yoğunluk korunur; sonraki hedef düşünce B'nin dozu ve bu yoğunluk durur", async () => {
    const u = await aYuklu();
    await hedef(u, B);
    await yaz(u, "1,25", "3");
    await yanitla(1, doz(87, 47, 27));
    await hedef(u, C);
    await yanitla(2, null);
    expect(satir(u)).toMatch(/hedef ve değerler değişmedi/); // B'nin önerisi tam geldi
    expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 87, duty: 47, durationMinutes: 27, intensity: 3 });
  });
});

describe("DA-04 — önerisi alınamayan hedef elle dozla seçilir", () => {
  it("KRİTİK: 'dozu elle yaz' → B seçilir; alanlarda A'nın dozu dururken Başlat KAPALI (yoğunluk yetmez), doz yazılınca açılır ve seans B adıyla", async () => {
    const u = await aYuklu();
    await hedef(u, B);
    expect(u.queryByTestId("kontrol-oneri-elle-sec")).toBeNull(); // istek uçuşta
    await yanitla(1, null);
    expect(u.queryByText(`"${B}" için dozu elle yaz`)).not.toBeNull();
    await elleSec(u);
    expect(u.queryByTestId("kontrol-oneri-elle-sec")).toBeNull();
    expect(satir(u)).toContain(`"${B}" seçildi, literatür önerisi yok`);
    expect(satir(u)).toMatch(/dozu elle yazın\. Siz yazana kadar seans başlatılamaz/);
    expect(u.queryByText(KAYNAK)).toBeNull();
    expect(await baslat(u)).toBeUndefined();
    await yaz(u, "1,25", "3");
    expect(await baslat(u)).toBeUndefined();
    await yaz(u, "75", "87");
    expect(satir(u)).toMatch(/yazmadığınız alanlar önceki değerinde/);
    expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 87, duty: 40, durationMinutes: 30, intensity: 3 });
  });

  it("KRİTİK SIRA: elle seçilen B yazılmadan C de alınamadı → yine B, Başlat hâlâ kapalı; öneri gelince B kendi dozuyla açılır", async () => {
    const u = await aYuklu();
    await hedef(u, B);
    await yanitla(1, null);
    await elleSec(u);
    await hedef(u, C);
    await yanitla(2, null);
    expect(satir(u)).toContain(`"${B}" seçili kaldı`);
    expect(await baslat(u)).toBeUndefined();
    await hedef(u, B);
    await yanitla(3, doz(87, 47, 27));
    expect(satir(u)).toBeNull();
    expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 87, duty: 47, durationMinutes: 27 });
  });

  it("KRİTİK SIRA: satır ve elle seçim ekrandan çıkıp dönünce DURUR — yeni istek gitmez, Başlat kilidi de kalkmaz", async () => {
    const u = await aYuklu();
    await hedef(u, B);
    await yanitla(1, null);
    await cikDon(u);
    expect(satir(u)).toContain(`"${B}" için literatür önerisi alınamadı`);
    await elleSec(u);
    await cikDon(u);
    expect(cozucu).toHaveLength(2);
    expect(satir(u)).toContain(`"${B}" seçildi, literatür önerisi yok`);
    expect(await baslat(u)).toBeUndefined();
    await yaz(u, "40", "33");
    expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 75, duty: 33, durationMinutes: 30 });
  });

  it("KRİTİK (EN): düğme, bekleme satırı ve 'seçili kaldı' satırı İngilizcede de aynı bilgiyi verir", async () => {
    const u = await aYuklu();
    try {
      await act(async () => { await i18n.changeLanguage("en"); });
      const [bEn, cEn] = [i18n.t("kontrol.hedef.enflamasyonAzaltma"), i18n.t("kontrol.hedef.kasSpazmi")];
      await hedef(u, bEn);
      await yanitla(1, null);
      expect(u.queryByText(`Enter the dose for "${bEn}" manually`)).not.toBeNull();
      await elleSec(u);
      expect(satir(u)).toContain(`"${bEn}" is selected without a literature recommendation`);
      expect(satir(u)).toContain("The session cannot be started until you do");
      await hedef(u, cEn);
      await yanitla(2, null);
      expect(satir(u)).toContain(`recommendation for "${cEn}" could not be fetched — "${bEn}" stays selected`);
      expect(satir(u)).toContain("still have their previous values");
      await hedef(u, bEn);
      await yaz(u, "30", "12");
      await yanitla(3, null);
      expect(satir(u)).toContain("if the recommendation arrives, it replaces the values you entered");
    } finally {
      await act(async () => { await i18n.changeLanguage("tr"); });
    }
  });
});

describe("DA-06 — 'literatür protokolü yok' uyarısı", () => {
  async function genelYuklu(): Promise<Ekran> {
    const u = render(<Kabuk />);
    await act(async () => {});
    await hedef(u, A);
    await yanitla(0, genelDoz(75, 40, 30));
    return u;
  }

  it("KRİTİK: genel dozda ilk elle değişim uyarıyı SİLMEZ (öteki alanlar hâlâ genel doz); üç alan da yazılınca kalkar", async () => {
    const u = await genelYuklu();
    expect(u.queryByText(GENEL)).not.toBeNull();
    await yaz(u, "30", "12");
    expect(u.queryByText(GENEL)).not.toBeNull();
    await yaz(u, "1,25", "3");
    await yaz(u, "75", "87");
    expect(u.queryByText(GENEL)).not.toBeNull();
    await yaz(u, "40", "47");
    expect(u.queryByText(GENEL)).toBeNull();
  });

  it("KRİTİK SIRA: başka hedefin önerisi alınamadı → dönülen genel dozun uyarısı da döner; elle seçilen yeni hedefe TAŞINMAZ", async () => {
    const u = await genelYuklu();
    await hedef(u, B);
    expect(u.queryByText(GENEL)).toBeNull();
    await yanitla(1, null);
    expect(u.queryByText(GENEL)).not.toBeNull();
    await elleSec(u);
    expect(u.queryByText(GENEL)).toBeNull();
  });

  it("KRİTİK SIRA: B uçuştayken bir alan yazıldı, genel doz geç geldi → uyarı var ve ekrandan çıkıp dönünce durur; B uçuştayken üçü de yazıldıysa yok", async () => {
    const u = await aYuklu();
    await hedef(u, B);
    await yaz(u, "30", "12");
    await yanitla(1, genelDoz(61, 33, 21));
    await cikDon(u);
    expect(u.queryByText(GENEL)).not.toBeNull();
    await hedef(u, C);
    await yaz(u, "61", "11");
    await yaz(u, "33", "13");
    await yaz(u, "12", "14");
    await yanitla(2, genelDoz(62, 34, 22));
    expect(u.queryByText(GENEL)).toBeNull();
    expect(await baslat(u)).toMatchObject({ targetCondition: C, frequency: 11, duty: 13, durationMinutes: 14 });
  });

  it("KARŞIT: literatür dozu (genel değil) elle değişince kaynak satırı kalkar, 'literatür yok' uyarısı da çıkmaz", async () => {
    const u = await aYuklu();
    await yaz(u, "30", "12");
    expect(u.queryByText(KAYNAK)).toBeNull();
    expect(u.queryByText(GENEL)).toBeNull();
  });
});

describe("DA-07 (Y771 · K-b59) — hedef seçilmeden doz yok", () => {
  const ac = async () => {
    const u = render(<Kabuk />);
    await act(async () => {});
    return u;
  };
  const alan = (u: Ekran, etiket: string) => u.queryByLabelText(etiket)?.props.value as string | undefined;
  const dozlar = (u: Ekran) => ["Frekans (Hz)", "Duty (%)", "Süre (dk)"].map((e) => alan(u, e));
  const yazAlan = async (u: Ekran, etiket: string, v: string) => { await act(async () => { fireEvent.changeText(u.getByLabelText(etiket), v); }); };
  const secililer = (u: Ekran) => [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => u.getByTestId(`kontrol-hedef-${i}`).props.accessibilityState.selected === true);
  const kapali = (u: Ekran) => u.getByTestId("kontrol-otomatik-baslat").props.accessibilityState?.disabled === true;
  const neden = (u: Ekran) => textOf(u.queryByTestId("kontrol-once-hedef")) ?? undefined;

  it("KRİTİK: ilk açılışta hiçbir hedef seçili değil, doz alanı yok, Başlat kapalı ve nedenini söyler; çıkıp dönünce de öyle", async () => {
    const u = await ac();
    for (let tur = 0; tur < 2; tur++) {
      expect(secililer(u)).toEqual([]);
      expect(dozlar(u)).toEqual([undefined, undefined, undefined]);
      expect(kapali(u)).toBe(true);
      expect(neden(u)).toMatch(/^Önce seans hedefini seçin/);
      expect(await baslat(u)).toBeUndefined();
      await cikDon(u);
    }
    expect(cozucu).toHaveLength(0); // öneri kendiliğinden istenmez
  });

  it("KRİTİK SIRA: ilk hedef seçildi → yanıt gelene dek alanlar BOŞ, Başlat kapalı (neden: 'alınıyor'); yanıt gelince o hedefin dozuyla başlar", async () => {
    const u = await ac();
    await hedef(u, B);
    expect(secililer(u)).toEqual([4]);
    expect(dozlar(u)).toEqual(["", "", ""]);
    expect(kapali(u)).toBe(true);
    expect(neden(u)).toBeUndefined();
    expect(u.queryByText("Literatür önerisi alınıyor…")).not.toBeNull();
    await yanitla(0, doz(87, 47, 27));
    expect(neden(u)).toBeUndefined();
    expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 87, duty: 47, durationMinutes: 27 });
  });

  it("KRİTİK SIRA: ilk hedefin önerisi alınamadı → yine hedefsiz; elle yazmak seçilince üç alan da yazılana dek Başlat kapalı (varsayılan doz sessizce girmez)", async () => {
    const u = await ac();
    await hedef(u, B);
    await yanitla(0, null);
    expect(secililer(u)).toEqual([]);
    expect(satir(u)).toContain(`"${B}" için literatür önerisi alınamadı`);
    expect(satir(u)).not.toMatch(/değişmedi|önceki|""/);
    expect(neden(u)).toMatch(/^Önce seans hedefini seçin/);
    await elleSec(u);
    expect(secililer(u)).toEqual([4]);
    expect(satir(u)).toContain(`"${B}" seçili; dozu elle yazın`);
    expect(satir(u)).not.toMatch(/önceki/);
    await yazAlan(u, "Frekans (Hz)", "33");
    await yazAlan(u, "Duty (%)", "22");
    expect(kapali(u)).toBe(true);
    expect(neden(u)).toMatch(/^Frekans, duty ve süreyi yazın/);
    await yazAlan(u, "Süre (dk)", "11");
    expect(satir(u)).toBeNull();
    expect(neden(u)).toBeUndefined();
    expect(await baslat(u)).toMatchObject({ targetCondition: B, frequency: 33, duty: 22, durationMinutes: 11 });
  });

  it("KRİTİK SIRA: ilk hedef uçuştayken frekans yazıldı, istek düştü → hedef kalır, boş alanlar yazılana dek kapalı; başka hedef de düşünce satır boş alanı söyler", async () => {
    const u = await ac();
    await hedef(u, B);
    await yazAlan(u, "Frekans (Hz)", "33");
    await yanitla(0, null);
    expect(secililer(u)).toEqual([4]);
    expect(dozlar(u)).toEqual(["33", "", ""]);
    expect(kapali(u)).toBe(true);
    await hedef(u, C);
    await yanitla(1, null);
    expect(secililer(u)).toEqual([4]);
    expect(satir(u)).toContain(`"${C}" için literatür önerisi alınamadı. "${B}" seçili; dozu elle yazın`);
  });

  it.each([["Frekans (Hz)", ""], ["Duty (%)", "  "], ["Süre (dk)", ""]])("KRİTİK: önerili dozda %s silinince Başlat kapanır (eskiden 50 Hz / %%25 / 20 dk varsayılanıyla başlardı)", async (etiket, bos) => {
    const u = await aYuklu();
    expect(kapali(u)).toBe(false);
    await yazAlan(u, etiket, bos);
    expect(kapali(u)).toBe(true);
    expect(neden(u)).toMatch(/^Frekans, duty ve süreyi yazın/);
    expect(await baslat(u)).toBeUndefined();
    await yazAlan(u, etiket, "9");
    expect(kapali(u)).toBe(false);
  });
});

it("DA-06: genel dozun üç alanı da elle yazıldı → sonraki hedef düşünce 'literatür protokolü yok' uyarısı GERİ GELMEZ (doz artık operatörün)", async () => {
  const u = render(<Kabuk />);
  await act(async () => {});
  await hedef(u, A);
  await yanitla(0, genelDoz(10, 12, 14));
  await yaz(u, "10", "31");
  await yaz(u, "12", "32");
  expect(u.queryByText(GENEL)).not.toBeNull();
  await yaz(u, "14", "33");
  expect(u.queryByText(GENEL)).toBeNull();
  await hedef(u, B);
  await yanitla(1, null);
  expect(satir(u)).toContain(`"${A}" seçili`);
  expect(u.queryByText(GENEL)).toBeNull();
});
