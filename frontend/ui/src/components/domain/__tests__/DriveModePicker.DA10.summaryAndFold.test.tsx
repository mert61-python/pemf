// Author: mertaygn, cglrgrkn
/**
 * DA-10 (INC-A-44 · UX-006 kalanı) — Sürüş kipi "Gelişmiş ▸" altına indi; katlıyken başlık seçili kipi söyler (`kipOzeti`).
 * KURAL: görünmeyen kiple sürüş olmaz → (1) özet yalnız kipi seçilebilen bobinleri sayar, bildirilmeyen yeteneği uydurmaz; (2) seçici
 * katlıyken çizilmez ama takılı kalır: kart seçilenden BAŞKA kiple sürüyorsa kırmızı uyarı katlıyken de görünür.
 * GERÇEK: DriveModePicker + katalog. SAHTE: apiClient (ağ), zamanlayıcı.
 */
jest.mock("@/services/apiClient", () => ({ apiPost: jest.fn(async () => ({ status: "success" })), platformConfirm: async () => true }));

import { act, render } from "@testing-library/react-native";
import i18n from "i18next";
import { kipOzeti, DriveModePicker } from "@/components/domain/DriveModePicker";
import type { CoilStatus } from "@/types/domain";

/** 1–5 iki yönlü sürülebilir, 6–7 yalnız tek yönlü; `istek[i]` bobin i+1'in kayıtlı isteği (yoksa bildirilmemiş). */
const bobinler = (istek: (boolean | undefined)[], ek: Partial<CoilStatus> = {}): CoilStatus[] =>
  Array.from({ length: 7 }, (_, i) => ({
    id: i + 1, connected: true, running: false, frequencyHz: 0, dutyCycle: 0, magneticMt: 0, objectTemp: 0, ambientTemp: 0, currentA: 0,
    bipolarYetenek: i < 5, unipolarIstek: istek[i], ...ek,
  }) as CoilStatus);
const BES = (u: boolean) => [u, u, u, u, u];

afterEach(async () => { jest.useRealTimers(); await act(async () => { await i18n.changeLanguage("tr"); }); });

describe("DA-10 — kipOzeti", () => {
  it("hepsi çift · hepsi tek · karışık (tek yönlü olanların numarası, sıralı); hep tek yönlü 6 ve 7 çift yönlüde adıyla yazar", () => {
    expect(kipOzeti(bobinler([...BES(false), true, true]))).toBe("çift yönlü (bobin 6, 7 hep tek yönlü)");
    expect(kipOzeti(bobinler(BES(false)).slice(0, 5))).toBe("çift yönlü (bipolar)"); // yalnız iki yönlü bobinler
    expect(kipOzeti(bobinler([...BES(true), true, true]))).toBe("tek yönlü (unipolar)");
    const [b1, b2, b3, b4, b5] = bobinler([true, false, true, false, true]);
    expect(kipOzeti([b3, b5, b1, b4, b2])).toBe("karışık (tek yönlü: 1, 3, 5)"); // geliş sırası ne olursa olsun numara sırası
  });

  it("KRİTİK GEÇ GELEN VERİ: yetenek bildirilmeden 'bilinmiyor'; bildirilince aynı çağrı gerçek kipi söyler", () => {
    expect(kipOzeti([])).toBe("bilinmiyor");
    expect(kipOzeti(bobinler(BES(false), { bipolarYetenek: undefined }))).toBe("bilinmiyor");
    expect(kipOzeti(bobinler(BES(false), { bipolarYetenek: false }))).toBe("bilinmiyor");
    expect(kipOzeti(bobinler(BES(false)))).toBe("çift yönlü (bobin 6, 7 hep tek yönlü)");
  });

  it("istek yoksa kartın bildirdiği kip, o da yoksa kart varsayılanı (çift yönlü)", () => {
    expect(kipOzeti(bobinler([], { unipolar: true }))).toBe("tek yönlü (unipolar)");
    expect(kipOzeti(bobinler(BES(false), { unipolar: true }))).toBe("çift yönlü (bobin 6, 7 hep tek yönlü)"); // istek öncelikli
    expect(kipOzeti(bobinler([]))).toBe("çift yönlü (bobin 6, 7 hep tek yönlü)");
  });

  it("STM dışı yuva (8. bobin) özete girmez", () => {
    const sekiz = { ...bobinler([true])[0], id: 8 } as CoilStatus;
    expect(kipOzeti([...bobinler(BES(false)), sekiz])).toBe("çift yönlü (bobin 6, 7 hep tek yönlü)");
  });

  it("EN: iki dil eş", async () => {
    await act(async () => { await i18n.changeLanguage("en"); });
    expect(kipOzeti(bobinler(BES(false)))).toBe("two-way (coils 6, 7 always one-way)");
    expect(kipOzeti(bobinler(BES(true)))).toBe("one-way (unipolar)");
    expect(kipOzeti(bobinler([false, true, false, false, false]))).toBe("mixed (one-way: 2)");
    expect(kipOzeti([])).toBe("unknown");
  });
});

describe("DA-10 — katlı seçici", () => {
  const surus = (kart: boolean) => bobinler(BES(false), { running: true, unipolar: kart, bipolarYetenek: true });

  it("KRİTİK: katlıyken seçici YOK; kart 3 sn'den uzun başka kiple sürerse kırmızı uyarı katlıyken de ÇIKAR, düzelince gider", () => {
    jest.useFakeTimers();
    const u = render(<DriveModePicker coils={surus(true)} stmConnected katli />);
    expect(u.toJSON()).toBeNull();
    act(() => { jest.advanceTimersByTime(3_100); });
    expect(u.getByTestId("surus-kipi-uyusmazlik")).toBeTruthy();
    expect(u.queryByText("Hepsi çift yönlü (Bipolar)")).toBeNull();
    u.rerender(<DriveModePicker coils={surus(false)} stmConnected katli />);
    expect(u.queryByTestId("surus-kipi-uyusmazlik")).toBeNull();
  });

  it("KARŞIT: açılınca seçici ve AYNI uyarı (tek kopya) — süre baştan başlamaz", () => {
    jest.useFakeTimers();
    const u = render(<DriveModePicker coils={surus(true)} stmConnected katli />);
    act(() => { jest.advanceTimersByTime(3_100); });
    u.rerender(<DriveModePicker coils={surus(true)} stmConnected />);
    expect(u.getByText("Hepsi çift yönlü (Bipolar)")).toBeTruthy();
    expect(u.getAllByTestId("surus-kipi-uyusmazlik")).toHaveLength(1);
  });
});
