// Author: mertaygn, cglrgrkn
/**
 * UX-031 — Kontrol'ün hızlı hasta seçimi (`HastaHizliSecim`): son 3 KAPSAMLI kayıt (D2.68 · Y103 · Y115 — seçiciyle aynı kural), seç → hasta seçilir
 * ve panel kapanır (başlatma YAPILMAZ), [Hasta ekle] → Hastalar, ✕ → kapanır, kimliksizken kimlik istemi, boşken profilin "henüz yok" metni.
 */
import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";

const mockNav = { setSelectedPatient: jest.fn(), navigateTo: jest.fn() };
const mockMode = { isExpert: true, isResearcher: false };
const mockOp = { operatorEmail: "vet@klinik.com", operators: [] as unknown[], kimlikDbOkunamiyor: false };
let mockOpVar = true;
const mockApiGet = jest.fn();
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => mockNav }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockMode }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => (mockOpVar ? mockOp : null) }));
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockApiGet(...a) }));

import { HastaHizliSecim } from "../HastaHizliSecim";
import { kimlikIstemiMetni } from "@/utils/patientScope";

const HASTALAR = ["Pamuk", "Boncuk", "Zeytin", "Duman"].map((name, i) => ({ id: `h${i}`, name, species: "Kedi" }));
const onKapat = jest.fn();
const ciz = async () => {
  const u = render(<HastaHizliSecim onKapat={onKapat} />);
  await act(async () => {});
  return u;
};

beforeEach(() => {
  mockNav.setSelectedPatient.mockClear();
  mockNav.navigateTo.mockClear();
  onKapat.mockClear();
  mockMode.isExpert = true;
  mockMode.isResearcher = false;
  mockOp.operatorEmail = "vet@klinik.com";
  mockOpVar = true;
  mockApiGet.mockReset().mockResolvedValue({ data: HASTALAR });
});

describe("UX-031 — hızlı hasta seçimi", () => {
  it("KRİTİK: son 3 kayıt (sunucu sırası) — 4. YOK; seç → hasta seçilir + panel kapanır (başlatma yok)", async () => {
    const u = await ciz();
    const adlar = u.getAllByLabelText(/^Seç: /).map((e) => String(e.props.accessibilityLabel));
    expect(adlar).toEqual(["Seç: Pamuk", "Seç: Boncuk", "Seç: Zeytin"]);
    fireEvent.press(u.getByLabelText("Seç: Boncuk"));
    expect(mockNav.setSelectedPatient).toHaveBeenCalledWith({ id: "h1", name: "Boncuk", species: "Kedi" });
    expect(onKapat).toHaveBeenCalledTimes(1);
  });

  it("KRİTİK (D2.68): ev sahibi yalnız KENDİ hayvanını görür", async () => {
    mockMode.isExpert = false;
    mockOp.operatorEmail = "sahip@ev.com";
    mockApiGet.mockResolvedValue({ data: [{ id: "a", name: "Benimki", operator_email: "sahip@ev.com" }, { id: "b", name: "Baskasi", operator_email: "dr@k.com" }] });
    const u = await ciz();
    expect(u.queryByLabelText("Seç: Benimki")).not.toBeNull();
    expect(u.queryByLabelText("Seç: Baskasi")).toBeNull();
  });

  it("KARŞIT (Y103): kimliksizken kayıt YOK, kimlik istemi", async () => {
    mockOp.operatorEmail = "";
    const u = await ciz();
    expect(u.queryAllByLabelText(/^Seç: /)).toHaveLength(0);
    expect(u.queryByText(/operatör/i)).not.toBeNull();
  });

  it.each([["klinik", true], ["ev sahibi", false]])(
    "KRİTİK (Y103 · INC-A-76 (7)): operatör bağlamı hiç yokken (%s) kimlik bilinmez → kayıt SIZMAZ, 'kayıtlı hasta yok' da denmez; kimlik istemi", async (_ad, isExpert) => {
      mockOpVar = false;
      mockMode.isExpert = isExpert;
      mockApiGet.mockResolvedValue({ data: [...HASTALAR, { id: "x", name: "Sahipli", operator_email: "dr@k.com" }] });
      const u = await ciz();
      expect(u.queryAllByLabelText(/^Seç: /)).toHaveLength(0);
      expect(u.queryByText(kimlikIstemiMetni())).not.toBeNull();
    });

  it("KARŞIT: liste boş → profilin 'henüz yok' metni; [Hasta ekle] → Hastalar; ✕ → kapanır", async () => {
    mockApiGet.mockResolvedValue({ data: [] });
    const u = await ciz();
    expect(u.queryAllByLabelText(/^Seç: /)).toHaveLength(0);
    fireEvent.press(u.getByTestId("kontrol-hasta-hizli-ekle"));
    expect(mockNav.navigateTo).toHaveBeenCalledWith("patients");
    expect(onKapat).toHaveBeenCalledTimes(1);
    fireEvent.press(u.getByTestId("kontrol-hasta-hizli-kapat"));
    expect(onKapat).toHaveBeenCalledTimes(2);
  });

  // INC-A-53 (3) (Y696 · erken inceleme A:G5b-2 DG-5 / PF-1 / PLT-4): okuma hatası (apiGet null — 503 "DB açılamadı") BOŞ liste sayılıyordu →
  // Başlat'ın üstünde "Kayıtlı hasta yok." + [Hasta ekle] → masadaki hayvana ÇİFT kart (D2-3.1 / D2.66 sınıfı). İstek de limitsizdi (DOG-3).
  it.each([[null], [{ status: "error" }], [{ data: "bozuk" }]])(
    "KRİTİK (DG-5): okunamayan liste (%o) 'kayıtlı hasta yok' DEĞİL — 'okunamadı' + [Tekrar Dene]; boş metni YOK",
    async (yanit) => {
      mockApiGet.mockResolvedValue(yanit);
      const u = await ciz();
      expect(u.queryByTestId("kontrol-hasta-hizli-okunamadi")).not.toBeNull();
      expect(u.queryByText("Kayıtlı hasta yok.")).toBeNull();
      mockApiGet.mockResolvedValue({ data: HASTALAR });
      fireEvent.press(u.getByTestId("kontrol-hasta-hizli-yeniden"));
      await act(async () => {});
      expect(u.queryByTestId("kontrol-hasta-hizli-okunamadi")).toBeNull();
      expect(u.queryByLabelText("Seç: Pamuk")).not.toBeNull();
    },
  );

  it("KARŞIT: GERÇEKTEN boş liste hâlâ profilin 'henüz yok' metni (okunamadı DEĞİL)", async () => {
    mockApiGet.mockResolvedValue({ data: [] });
    const u = await ciz();
    expect(u.queryByTestId("kontrol-hasta-hizli-okunamadi")).toBeNull();
    expect(u.queryByText("Kayıtlı hasta yok.")).not.toBeNull();
  });

  it("KRİTİK (PF-1 / DOG-3): istek sayfalı — limitsiz /patients tüm tabloyu deşifre ettirmez", async () => {
    await ciz();
    expect(mockApiGet).toHaveBeenCalledTimes(1);
    expect(mockApiGet.mock.calls[0][0]).toBe("/patients?limit=30");
  });

  it("KARŞIT: yanıt söküldükten sonra gelirse yazılmaz; yüklenirken kayıt yok", async () => {
    let coz!: (v: unknown) => void;
    mockApiGet.mockImplementation(() => new Promise((r) => (coz = r)));
    const u = render(<HastaHizliSecim onKapat={onKapat} />);
    expect(u.queryAllByLabelText(/^Seç: /)).toHaveLength(0);
    u.unmount();
    await act(async () => coz({ data: HASTALAR }));
  });
});
