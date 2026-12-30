// Author: mertaygn, cglrgrkn
/** GK6 YENİ-2: sıradaki analiz başlayınca yalnız ÖNCEKİ ANALİZİN hata iletisi kapanır; başka hiçbir hata (güvenlik iletileri) kapanmaz. */
import React from "react";
import { act, render } from "@testing-library/react-native";
import { ToastProvider, tostSuresi } from "@/components/ui/ToastProvider";
import { apiPost } from "@/services/apiClient";
import { serviceConfig } from "@/services/config";
import { ANALYSIS_JOB, closeAnalysisError, emitToast, noteJobError } from "@/services/toastBridge";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const ANALIZ = "Fotoğrafta kabin halkası bulunamadı. Kamerayı yeniden yerleştirip bir fotoğraf daha çekin.";
let u: ReturnType<typeof render>;
beforeEach(() => {
  jest.useFakeTimers();
  u = render(<ToastProvider>{null}</ToastProvider>);
});
afterEach(() => {
  closeAnalysisError();
  jest.useRealTimers();
  jest.restoreAllMocks();
});
const goster = (metin: string, tur: "success" | "error" | "info" = "error") => act(() => { emitToast(metin, tur); });
const analizHatasi = (metin = ANALIZ) => act(() => { emitToast(metin, "error"); noteJobError(ANALYSIS_JOB, metin); });
const yeniAnaliz = () => act(() => closeAnalysisError());
const gecir = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });

it("KRİTİK: yeni analiz başlayınca eski analiz hatası kalkar, başarı iletisi görünür ve kendi süresince durur", () => {
  analizHatasi();
  goster("Panoya kopyalandı.", "success");
  expect(u.queryByText("Panoya kopyalandı.")).toBeNull(); // hata dururken başarı iletisi onu ezmez
  gecir(tostSuresi(ANALIZ) - 1000);
  yeniAnaliz();
  expect(u.queryByText(ANALIZ)).toBeNull();
  goster("Panoya kopyalandı.", "success");
  gecir(2000); // eski hatanın süresi bu arada doldu
  expect(u.queryByText("Panoya kopyalandı.")).not.toBeNull();
  gecir(2000);
  expect(u.queryByText("Panoya kopyalandı.")).toBeNull();
});

it.each(["ACİL DURDUR gönderilemedi", "Durdurma doğrulanamadı", "Cihaz bağlantısı koptu"])("KRİTİK: '%s' ne yeni analizle ne başarı iletisiyle kapanır", (guvenlik) => {
  analizHatasi();
  goster(guvenlik); // analiz hatasının yerine geçti
  yeniAnaliz();
  goster("Panoya kopyalandı.", "success");
  expect(u.queryByText(guvenlik)).not.toBeNull();
  yeniAnaliz();
  expect(u.queryByText(guvenlik)).not.toBeNull();
});

it("kapatma bir kez geçerlidir: aynı metin sonradan başka yerden gelirse kapanmaz", () => {
  analizHatasi();
  yeniAnaliz();
  goster(ANALIZ);
  yeniAnaliz();
  expect(u.queryByText(ANALIZ)).not.toBeNull();
});

it("süresi dolup kalkan hatadan sonra başarı iletisi görünür", () => {
  analizHatasi();
  gecir(tostSuresi(ANALIZ) + 1000);
  goster("Kaydedildi", "success");
  expect(u.queryByText("Kaydedildi")).not.toBeNull();
});

it("bildirim alanı kapalıyken yeni analiz çökmez", () => {
  analizHatasi();
  u.unmount();
  expect(() => closeAnalysisError()).not.toThrow();
});

describe("sunucu isteğinin hatası", () => {
  const iste = async (job?: string) => {
    serviceConfig.apiBaseUrl = "http://127.0.0.1:9/api";
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    global.fetch = jest.fn(async () => ({ ok: false, status: 500, headers: { get: () => null }, json: async () => ({ detail: "Model yüklenemedi" }) })) as unknown as typeof fetch;
    await act(async () => { await apiPost("/ai/disease", {}, null, { job }); });
    expect(u.queryByText(/Model yüklenemedi/)).not.toBeNull();
    yeniAnaliz();
  };
  it("analiz isteğiyse yeni analizle kalkar", async () => {
    await iste(ANALYSIS_JOB);
    expect(u.queryByText(/Model yüklenemedi/)).toBeNull();
  });
  it("KRİTİK: başka istekse kalır", async () => {
    await iste();
    expect(u.queryByText(/Model yüklenemedi/)).not.toBeNull();
  });
});
