// Author: mertaygn, cglrgrkn
/**
 * I18N-P1 · AI Pro bileşenleri (AiProPanel, AiSpecApprovalModal, AiReviewControls, PemfGateBox, FollowChart, aipro/*) iki dilde.
 * TR görünüm göç öncesiyle BAYT BAYT aynı; EN doğru ve sade. ⚠️ Beklenen metinler BURADA sabittir (üründen okunmaz).
 * Kritik: sürüş / seans / bobin metinleri (critical-keys.json) iki dilde ölçülür; veriye giden değerler dilden bağımsız kalır.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});

let mockDurum: Record<string, unknown> = { active: false, localized: false };
let mockEnvanter: unknown = { moduller: [] };
let mockOneri: unknown = { proposalId: "p1", specs: {}, meta: {} };
let mockStop: unknown = null;
let mockBos: string[] = []; // bu yollara giden komutlar sunucuya "ulaşmaz" (apiPost null döner)
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => (yol === "/ai/hazirlik" ? mockEnvanter : mockDurum)),
  apiPost: jest.fn(async (yol: string) => {
    if (mockBos.includes(yol)) return null;
    if (yol === "/ai/pro/propose") return mockOneri;
    if (yol === "/ai/pro/stop") return mockStop;
    return { status: "success" };
  }),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => false),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
let mockKare: Record<string, unknown> | undefined;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: mockKare, aiVisionFresh: !!mockKare }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

import { apiPost, platformAlert, platformConfirm } from "@/services/apiClient";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";

import { AiProPanel } from "../AiProPanel";
import { AiReviewControls, ReviewBadge, kaydedilemediMetni, reviewEtiketi } from "../AiReviewControls";
import { AiSpecApprovalModal } from "../AiSpecApprovalModal";
import { PemfGateBox } from "../PemfGateBox";
import { FollowChart } from "../FollowChart";
import { modelProfili } from "../aiProProfiles";
import { HedefHalkalari, HedefListesi } from "../aipro/TargetPicker";
import { CalibrationBadge } from "../aipro/CalibrationBadge";
import { ModelChoiceCards } from "../aipro/ModelChoiceCards";

const depo = { setItem: async () => undefined };
const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { active: false, localized: false };
  mockEnvanter = { moduller: [] };
  mockOneri = { proposalId: "p1", specs: {}, meta: {} };
  mockStop = null;
  mockBos = [];
  (apiPost as jest.Mock).mockClear();
  (platformAlert as jest.Mock).mockClear();
  (platformConfirm as jest.Mock).mockClear();
});
afterEach(async () => {
  jest.useRealTimers();
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

async function enYap() {
  __bayrakTestiAyarla(true);
  await act(async () => {
    await dilSec("en", depo);
  });
}

/** Ağaçtaki TÜM metin düğümlerini sırayla birleştirir (iç içe <Text> / Trans parçaları tek cümle olur). */
function metin(u: ReturnType<typeof render>): string {
  const topla = (n: any): string => {
    if (n == null) return "";
    if (typeof n === "string") return n;
    if (Array.isArray(n)) return n.map(topla).join("");
    return topla(n.children);
  };
  return topla(u.toJSON());
}
async function ilerlet(n = 2) {
  for (let i = 0; i < n; i++) {
    await act(async () => {
      jest.advanceTimersByTime(3000);
      await Promise.resolve();
    });
  }
}
async function panelCiz(ekstra: Record<string, unknown> = {}) {
  const u = render(<AiProPanel patientName="Tekir" {...ekstra} />);
  await act(async () => {});
  return u;
}
async function arastirmaPanel(ekstra: Record<string, unknown> = {}) {
  mockEnvanter = {
    moduller: [
      { modul: "em_fantom", hazir: true },
      { modul: "em_petri", hazir: true },
      { modul: "petri_yolo", hazir: true },
    ],
  };
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" {...ekstra} />);
  await act(async () => {});
  return u;
}

describe("AiProPanel — kedi hattı", () => {
  /** Boşta, hazırlıkta ve seans sürerken ekranda yazanlar (üç durumun paneli ayrı). */
  async function durumlar(baslatEtiketi: string) {
    const u = await panelCiz();
    const bosta = metin(u);
    await act(async () => {
      fireEvent.press(u.getByLabelText(baslatEtiketi));
    });
    const hazirlikta = metin(u);
    mockDurum = { active: true, localized: false, organId: 0 };
    await ilerlet(1);
    return { u, bosta, hazirlikta, seansta: metin(u) };
  }
  const iceriyor = (m: string, beklenen: string[]) => expect(beklenen.filter((b) => !m.includes(b))).toEqual([]);

  it("TR: etiketler ve düğme ipuçları — boşta, hazırlıkta, seansta", async () => {
    const u = await panelCiz();
    expect(u.getByLabelText("Hedef organ: Mide")).toBeTruthy();
    expect(u.getByLabelText("AI Pro otonom seansı başlat").props.accessibilityHint).toBe("Kamera kapalı-döngüsüyle bobinleri otomatik sürer");
    u.unmount();
    const d = await durumlar("AI Pro otonom seansı başlat");
    iceriyor(d.bosta, [
      "Hedef Organ", "Tüm Vücut", "Mide", "Böbrek", "Bağırsak", "Süre (dk)",
      "AI Pro Başlat (100 Hz)", // AP-12 (S-AP.7): seçili frekans (varsayılan 100)
      "Kamera organı bulur ve bir plan önerir; siz onaylamadan bobin çalışmaz.",
    ]);
    iceriyor(d.hazirlikta, ["Hazırlanıyor…", "Hazırlığı durdur", "Yeniden Konumla", "Ayarları değiştir", "Organ", "Güven", "X (mm)", "Frekans", "100 Hz", "20 dk"]);
    iceriyor(d.seansta, ["Bobin durumu", "Bobin 1", "Bobin 7", "Frekans", "Kalan", "AI Pro'yu Durdur", "Güven", "X (mm)"]);
    expect(d.u.getByLabelText("Hedef organı yeniden konumla")).toBeTruthy();
  });

  it("EN: etiketler, organ adları ve düğme ipuçları — boşta, hazırlıkta, seansta", async () => {
    await enYap();
    const u = await panelCiz();
    expect(u.getByLabelText("Target organ: Stomach")).toBeTruthy();
    expect(u.getByLabelText("Start the AI Pro autonomous session").props.accessibilityHint).toBe(
      "Drives the coils automatically with the camera closed loop",
    );
    u.unmount();
    const d = await durumlar("Start the AI Pro autonomous session");
    iceriyor(d.bosta, [
      "Target Organ", "Whole Body", "Stomach", "Kidney", "Intestine", "Duration (min)", "Start AI Pro (100 Hz)",
      T("ai.pro.not.kediWebSeans"),
    ]);
    iceriyor(d.hazirlikta, ["Preparing…", "Stop preparation", "Re-locate", "Organ", "Confidence", "X (mm)", "Frequency", "100 Hz", "20 min"]);
    iceriyor(d.seansta, ["Coil status", "Coil 1", "Coil 7", "Frequency", "Remaining", "Confidence", "X (mm)"]);
    expect(d.u.getByLabelText("Re-locate the target organ")).toBeTruthy();
    for (const m of [d.bosta, d.hazirlikta, d.seansta]) expect(m).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
  });

  it("KRİTİK: sürüş kapalı — neden + eylem ve düğme etiketi iki dilde (TR birebir, EN doğru)", async () => {
    mockDurum = { active: false, kediAiProSurusAcik: false };
    let u = await panelCiz();
    expect(u.getByLabelText("AI Pro analiz ve öneri — kedi sürüşü kapalı").props.accessibilityHint).toBe(
      "Organı konumlar ve doz önerisi hazırlar; bobin sürmez",
    );
    expect(
      u.getAllByText(
        "Kedide AI Pro sürüşü bu cihazda kapalı. Analizi ve öneriyi inceleyebilirsiniz; seansı Seans ekranından elle başlatın.",
      ).length,
    ).toBeGreaterThan(0);
    expect(u.getAllByText("Analiz ve Öneri (sürüş kapalı)").length).toBeGreaterThan(0);
    u.unmount();
    await enYap();
    u = await panelCiz();
    expect(u.getByLabelText("AI Pro analysis and recommendation — cat driving is off").props.accessibilityHint).toBe(
      "Locates the organ and prepares a dose recommendation; no coil is driven",
    );
    expect(
      u.getAllByText(
        "AI Pro driving for cats is turned off on this device. You can review the analysis and the recommendation; start the session manually from the Session screen.",
      ).length,
    ).toBeGreaterThan(0);
    expect(u.getAllByText("Analysis and Recommendation (driving off)").length).toBeGreaterThan(0);
  });

  it("KRİTİK: durdurma komutu ulaşmadı → uyarı (ACİL DURDUR yönlendirmesiyle) iki dilde; istek gövdesi dilden bağımsız", async () => {
    mockDurum = { active: true, organId: 2, remainingSec: 60 };
    let u = await panelCiz();
    await ilerlet(1);
    await act(async () => {
      fireEvent.press(u.getByLabelText("AI Pro otonom seansı durdur"));
    });
    await act(async () => {});
    expect(platformAlert).toHaveBeenLastCalledWith(
      "Durdurulamadı",
      "Otonom seans durdurma komutu sunucuya ulaşmadı. Bağlantıyı kontrol edip tekrar deneyin; sorun sürerse ACİL DURDUR kullanın.",
      { guvenlik: true },
    );
    const trCagri = (apiPost as jest.Mock).mock.calls.filter((c) => c[0] === "/ai/pro/stop").map((c) => JSON.stringify(c.slice(1)));
    u.unmount();
    (apiPost as jest.Mock).mockClear();
    (platformAlert as jest.Mock).mockClear();
    await enYap();
    u = await panelCiz();
    await ilerlet(1);
    expect(u.getByLabelText("Stop the AI Pro autonomous session").props.accessibilityHint).toBe("Stops the coils");
    await act(async () => {
      fireEvent.press(u.getByLabelText("Stop the AI Pro autonomous session"));
    });
    await act(async () => {});
    expect(platformAlert).toHaveBeenLastCalledWith(
      "Could not be stopped",
      "The autonomous session stop command did not reach the server. Check the connection and try again; if the problem continues, use EMERGENCY STOP.",
      { guvenlik: true },
    );
    const enCagri = (apiPost as jest.Mock).mock.calls.filter((c) => c[0] === "/ai/pro/stop").map((c) => JSON.stringify(c.slice(1)));
    expect(enCagri).toEqual(trCagri); // veriye giden gövde: EN iken TR ile bayt bayt aynı
  });

  it("hastasız başlatma onayı iki dilde; sözlük terimi (Hasta / patient) cümleye girer", async () => {
    let u = render(<AiProPanel />);
    await act(async () => {});
    await act(async () => {
      fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat"));
    });
    expect(platformConfirm).toHaveBeenLastCalledWith(
      "Hasta seçilmedi",
      "Otonom seansı hiçbir hastaya bağlanmadan kaydedilecek; seans geçmişinde sahipsiz görünür.\n\nYine de başlatmak istiyor musunuz?",
      "Hastasız başlat",
    );
    u.unmount();
    (platformConfirm as jest.Mock).mockClear();
    await enYap();
    u = render(<AiProPanel />);
    await act(async () => {});
    await act(async () => {
      fireEvent.press(u.getByLabelText("Start the AI Pro autonomous session"));
    });
    expect(platformConfirm).toHaveBeenLastCalledWith(
      "Patient not selected",
      "The autonomous session will be saved without being linked to any patient; it will appear without an owner in the session history.\n\nDo you still want to start it?",
      "Start without a patient",
    );
  });

  it("güven dökümü + hat kalitesi: TR ondalık virgül, EN ondalık nokta; tavan / maske yüzdeleri", async () => {
    const bilesen = {
      pose_confidence: 0.7,
      depth_factor: 0.95,
      mask_factor: 0.8,
      uncertainty_factor: 0.93,
      calibration_cap: 0.25,
      pnp_hata_cm: 2.58,
      ayna_uyarisi: true,
      anatomik_gecti: false,
    };
    mockDurum = { active: true, localized: true, reliability: 0.62, guvenDokumu: bilesen }; // ölçüm paneli hazırlıkta ve seansta
    let u = await panelCiz();
    await ilerlet(2);
    const tr = String(u.getByText(/Güven dökümü:/).props.children);
    expect(tr).toBe(
      "Güven dökümü: poz %70 × derinlik 0,95 × maske-dışı ×0,6 × belirsizlik 0,93 · kalibrasyonsuz — tavan %25" +
        " · PnP uyum hatası ≈ 2,6 cm" +
        " · sağ-sol (ayna) belirsizliği — kabindeyse hastanın duruşunu, telefonla çekiyorsanız açıyı biraz değiştirin" +
        " · anatomik tutarsızlık — organ yerleşimi doğrulanamadı; kabindeyse hastanın duruşunu, telefonla çekiyorsanız açıyı biraz değiştirip yeniden konumlayın",
    );
    u.unmount();
    await enYap();
    u = await panelCiz();
    await ilerlet(2);
    const en = String(u.getByText(/Confidence breakdown:/).props.children);
    expect(en).toBe(
      "Confidence breakdown: pose 70% × depth 0.95 × outside-mask ×0.6 × uncertainty 0.93 · uncalibrated — cap 25%" +
        " · PnP fit error ≈ 2.6 cm" +
        " · left-right (mirror) ambiguity — in the cabin change the patient's posture slightly, with the phone change the angle" +
        " · anatomical inconsistency — the organ placement could not be verified; in the cabin change the patient's posture slightly, with the phone change the angle, then re-locate",
    );
  });

  it("hazırlık şeridi (kedi): hayvan aranıyor → hayvan görünüyor aşamaları iki dilde (organ adı dile göre)", async () => {
    const kos = async (baslatEtiketi: string) => {
      mockDurum = { active: false, localized: false };
      const u = await panelCiz();
      await act(async () => {
        fireEvent.press(u.getByLabelText(baslatEtiketi));
      });
      await ilerlet(1);
      const bekleme = metin(u); // BG73: ilk ölçüm gelmeden "aranıyor" denmez
      mockKare = { imageBase64: "QUJD", detected: false, reliability: 0 };
      await ilerlet(1);
      const ilk = metin(u);
      mockDurum = { active: false, localized: false, catDetected: true };
      await ilerlet(2);
      mockKare = undefined;
      return { bekleme, ilk, ikinci: metin(u), u };
    };
    let r = await kos("AI Pro otonom seansı başlat");
    expect(r.bekleme).toContain("Hazırlık başladı, ilk ölçüm bekleniyor…");
    expect(r.ilk).toContain("Hayvan aranıyor… hastayı yeşil halkaların içine alın");
    expect(r.ikinci).toContain("Hayvan görünüyor, Tüm Vücut aranıyor… (hastanın duruşunu biraz değiştirin)");
    r.u.unmount();
    await enYap();
    r = await kos("Start the AI Pro autonomous session");
    expect(r.bekleme).toContain("Preparation started, waiting for the first measurement…");
    expect(r.ilk).toContain("Looking for the animal… place the patient inside the green rings");
    expect(r.ikinci).toContain("The animal is visible, looking for Whole Body… (change the patient's posture slightly)");
  });
  it("KRİTİK: organ değiştirme / yeniden konumlama / hazırlık komutu ulaşmadı → uyarılar iki dilde", async () => {
    const hepsi = ["/ai/pro/organ", "/ai/pro/calibrate", "/ai/pro/hazirlik/baslat"];
    mockBos = hepsi;
    const kos = async (organEtiketi: string, konumlaEtiketi: string, baslatEtiketi: string) => {
      const u = await panelCiz();
      await act(async () => {
        fireEvent.press(u.getByLabelText(organEtiketi));
      });
      await act(async () => {});
      const organUyari = (platformAlert as jest.Mock).mock.calls.pop();
      await act(async () => {
        fireEvent.press(u.getByLabelText(baslatEtiketi));
      });
      await act(async () => {});
      const m = metin(u);
      // "Yeniden Konumla" hazırlıkta: önizleme açık, taze ölçüm isteği ulaşmıyor
      mockBos = ["/ai/pro/calibrate"];
      await ilerlet(1); // aynı düğmeye hızlı çift dokunuş tek sayılır
      await act(async () => {
        fireEvent.press(u.getByLabelText(baslatEtiketi));
      });
      await act(async () => {});
      await act(async () => {
        fireEvent.press(u.getByLabelText(konumlaEtiketi));
      });
      await act(async () => {});
      const konumUyari = (platformAlert as jest.Mock).mock.calls.pop();
      mockBos = hepsi;
      return { organUyari, konumUyari, m, u };
    };
    let r = await kos("Hedef organ: Mide", "Hedef organı yeniden konumla", "AI Pro otonom seansı başlat");
    expect(r.organUyari).toEqual(["Organ değiştirilemedi", "Komut sunucuya ulaşmadı — tekrar deneyin."]);
    expect(r.konumUyari).toEqual(["Yeniden konumlandırılamadı", "Komut sunucuya ulaşmadı — tekrar deneyin."]);
    expect(r.m).toContain("Hazırlık komutu sunucuya ulaşmadı — bağlantıyı kontrol edip tekrar deneyin.");
    r.u.unmount();
    await enYap();
    (platformAlert as jest.Mock).mockClear();
    r = await kos("Target organ: Stomach", "Re-locate the target organ", "Start the AI Pro autonomous session");
    expect(r.organUyari).toEqual(["Could not change the organ", "The command did not reach the server — try again."]);
    expect(r.konumUyari).toEqual(["Could not re-locate", "The command did not reach the server — try again."]);
    expect(r.m).toContain("The preparation command did not reach the server — check the connection and try again.");
  });

  it("KRİTİK: kabin kamerası açılamadı uyarısı (başlık dile göre; sunucunun hata metni AYNEN)", async () => {
    const dene = async (baslatEtiketi: string) => {
      mockDurum = { active: false, localized: false };
      const u = await panelCiz();
      await act(async () => {
        fireEvent.press(u.getByLabelText(baslatEtiketi));
      });
      mockDurum = { active: false, localized: false, hazirlikHata: "Kamera açılamadı (sunucu)" };
      await ilerlet(1);
      const c = (platformAlert as jest.Mock).mock.calls.pop();
      u.unmount();
      return c;
    };
    expect(await dene("AI Pro otonom seansı başlat")).toEqual(["Kabin kamerası açılamadı", "Kamera açılamadı (sunucu)"]);
    await enYap();
    expect(await dene("Start the AI Pro autonomous session")).toEqual(["The cabin camera could not be opened", "Kamera açılamadı (sunucu)"]);
  });
});

describe("AiProPanel — araştırma (fantom / petri)", () => {
  it("TR: model kartları, seçilmeden başlatma sebebi", async () => {
    const u = await arastirmaPanel();
    const m = metin(u);
    expect(m).toContain("Hedef modeli");
    expect(m).toContain("Fantom Tümör");
    expect(m).toContain("Silikon fantomdaki mavi tümör odaklarını bulur; odağa doz önerir.");
    expect(m).toContain("Petri plakasındaki kuyuları bulur; kanserli kuyuya doz önerir.");
    expect(m).not.toContain("Adım 1/5"); // UX-035 (G5b-3b): sahte adım göstergesi (AdimGostergesi) kaldırıldı — tek ekran
    expect(m).toContain("Önce bir hedef modeli seçin.");
    expect(m).toContain("Hazırlığı Başlat");
    expect(m).toContain("Kamera hedefi bulur, 7 bobin için doz önerir; siz onaylamadan hiçbir bobin çalışmaz.");
  });

  it("EN: model kartları, seçilmeden başlatma sebebi; veriye giden `model` değeri aynı", async () => {
    await enYap();
    const u = await arastirmaPanel();
    const m = metin(u);
    expect(m).toContain("Target model");
    expect(m).toContain("Tumor Phantom");
    expect(m).toContain("Finds the blue tumor foci in the silicone phantom; recommends a dose for the focus.");
    expect(m).toContain("Finds the wells in the well plate; recommends a dose for the cancerous well.");
    expect(m).not.toContain("Step 1/5");
    expect(m).toContain(T("ai.pro.baslatKapali.modelYok"));
    expect(m).toContain("Start Preparation");
    expect(m).toContain(T("ai.pro.not.arastirmaGiris"));
    expect(m).not.toMatch(/[çğışÇĞİŞ]/);
    await act(async () => {
      fireEvent.press(u.getByLabelText(/Tumor Phantom/));
    });
    await act(async () => {
      fireEvent.press(u.getByLabelText("Start the AI Pro autonomous experiment"));
    });
    const govde = (apiPost as jest.Mock).mock.calls.filter((c) => c[0] === "/ai/pro/hazirlik/baslat").pop()?.[1];
    expect(govde?.model).toBe("fantom");
    expect(m).not.toContain("Adım");
  });

  /** Hazırlık satırlarının durumu, sırayla: kamera · konum · örnek. */
  const satirlar = (u: ReturnType<typeof render>) =>
    ["kamera", "konum", "ozne"].map((ad) => ["done", "pending", "blocked"].filter((d) => u.queryByTestId(`aipro-hazirlik-ilerleme-${ad}-${d}`)).join("+") || "yok").join(" ");

  it("hazırlık şeridi (özne aranıyor): TR özne + ilerleme satırları, 10 sn sonra ipucu (UX-083); EN 'Looking for the phantom…'", async () => {
    let u = await arastirmaPanel();
    mockKare = { imageBase64: "QUJD", detected: false, reliability: 0 }; // UX-046: kamera kare veriyor (yoksa 10 sn sonra "görüntü vermiyor")
    await act(async () => {
      fireEvent.press(u.getByLabelText(/Fantom Tümör/));
    });
    await act(async () => {
      fireEvent.press(u.getByLabelText("AI Pro otonom deneyi başlat"));
    });
    await act(async () => {});
    // UX-083: yerleştirme ipucu yalnız özne 10 sn'de bulunamadıysa — önce yalnız "aranıyor" + ilerleme satırı
    expect(metin(u)).not.toContain("Fantomu tepsinin ortasına");
    expect(satirlar(u)).toBe("pending pending pending"); // DA-20: hazırlıktan ÖNCEKİ kare kamerayı açık göstermez
    mockKare = { imageBase64: "QUJD", detected: false, reliability: 0 };
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(satirlar(u)).toBe("done pending pending");
    expect(metin(u)).toContain("Fantom aranıyor");
    for (let i = 0; i < 11; i++) await act(async () => { jest.advanceTimersByTime(1000); });
    expect(metin(u)).toContain("Fantom aranıyor… Fantomu tepsinin ortasına düz yerleştirin; kabin işareti de kadrajda kalsın.");
    u.unmount();
    await enYap();
    u = await arastirmaPanel();
    await act(async () => {
      fireEvent.press(u.getByLabelText(/Tumor Phantom/));
    });
    await act(async () => {
      fireEvent.press(u.getByLabelText("Start the AI Pro autonomous experiment"));
    });
    await act(async () => {});
    mockKare = { imageBase64: "QUJD", detected: false, reliability: 0 };
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(satirlar(u)).toBe("done pending pending");
    expect(metin(u)).toContain("Looking for the phantom");
    for (let i = 0; i < 11; i++) await act(async () => { jest.advanceTimersByTime(1000); });
    expect(metin(u)).toContain("Looking for the phantom… Place the phantom flat in the middle of the tray; keep the cabin marker in the frame too.");
    mockKare = undefined;
  });
});

describe("AiSpecApprovalModal", () => {
  const SPECS: any = {
    organ_id: 1,
    duration_minutes: 20,
    coil_ids: [1, 2, 3],
    D: [0.3, 0.125, 0],
    P: [0, 10, 20],
    e_field: 0.07,
    e_cancer: 0.5,
    e_healthy: 0.1,
    model: "fantom",
    patient_name: "",
    target_label: "Tümör 1",
  };
  const META: any = {
    x_mm: 1.5,
    y_mm: 2.5,
    z_mm: 3,
    reliability: 0.4,
    method: "aruco_pnp",
    otomatik_secim: true,
    ood: true,
    xaiSensitivity: [
      { feature: "x", etki: 0.4, surukleyen: true },
      { feature: "organ_id", etki: 0.2, egitim_disi: true },
      { feature: "duty_sum", etki: 0, ogrenilmemis: true },
    ],
  };
  const ciz = (ekstra: Record<string, unknown> = {}) => {
    const u = render(
      <AiSpecApprovalModal visible specs={SPECS} meta={META} onApprove={jest.fn()} onReject={jest.fn()} onDismiss={jest.fn()} {...ekstra} />,
    );
    // UX-037 (G5b-3b): araştırmada hesap ayrıntısı (konum, rozet, tam bobin tablosu …) "Ayrıntılar ▸" katında
    if (u.queryByTestId("ai-onay-ayrintilar-ac")) fireEvent.press(u.getByTestId("ai-onay-ayrintilar-ac"));
    return u;
  };

  it("TR (araştırma): göç öncesiyle aynı başlık / lead / ölçüler / açıklama satırları", () => {
    const m = metin(ciz());
    for (const s of [
      "Deney önerisi — Fantom Tümör · Tümör 1",
      "Araştırma amaçlı model tahmini",
      "Deney onaylanmadan başlamaz. Değerleri inceleyip onaylayın ya da gerekçesiyle reddedin.",
      "Örnek",
      "— seçilmedi (hiçbir kayda bağlanmadan kaydedilir)",
      "Süre",
      "20 dk",
      "Sürülen bobin",
      "2/3",
      "Konum (mm)",
      "x 1,5 · y 2,5 · z 3,0",
      "3B konum: kabin işaretiyle doğrulandı",
      "Otomatik seçilen hedef mühürlendi: deney boyunca yalnız Tümör 1 sürülür; hedef kaybolursa sürüş durur.",
      "Lokalizasyon güveni düşük (%40) — konumu doğrulayın.",
      "Bobin duty (%)",
      "30 · 12,5 · 0",
      "Faz (°)",
      "0 · 10 · 20",
    ]) {
      expect(m).toContain(s);
    }
    // Y369: SPECS / META eski alanları (e_cancer / e_healthy / ood / xaiSensitivity) taşısa da göreli alan, eğitim aralığı ve
    // "dozu en çok belirleyen" satırları ARTIK YOK (hocanın EM doz vekil modelleri silindi).
    for (const s of ["Tahmini alan", "eğitim aralığı", "Dozu en çok belirleyen", "Öğrenilmemiş girdi"]) {
      expect(m).not.toContain(s);
    }
  });

  it("EN (araştırma): başlık / lead (kalın parça ile) / ölçüler / ondalık nokta / yüzde sonda", async () => {
    await enYap();
    const u = ciz();
    const m = metin(u);
    for (const s of [
      "Experiment recommendation — Tumor Phantom · Tümör 1",
      "Model estimate for research purposes",
      "An experiment does not start without approval. Review the values and approve, or reject with a reason.",
      "Sample",
      "— not selected (saved without being linked to a record)",
      "Duration",
      "20 min",
      "Driven coils",
      "2/3",
      "Position (mm)",
      "x 1.5 · y 2.5 · z 3.0",
      "3D position: verified with the cabin marker",
      "The automatically selected target is sealed: only Tümör 1 is driven during the experiment; if the target is lost, driving stops.",
      "Localization confidence is low (40%) — verify the position.",
      "Coil duty (%)",
      "30 · 12.5 · 0",
      "Phase (°)",
      "0 · 10 · 20",
    ]) {
      expect(m).toContain(s);
    }
    for (const s of ["Estimated field", "training range", "Main dose determinants", "Unlearned input"]) {
      expect(m).not.toContain(s); // Y369 (TR kolu ile aynı)
    }
    expect(u.getByLabelText("AI experiment recommendation approval dialog")).toBeTruthy();
    expect(u.getByLabelText("Reject the recommendation")).toBeTruthy();
    expect(u.getByLabelText("Approve the recommendation and start the experiment")).toBeTruthy();
    expect(m).toContain("Approve and Start");
  });

  it("KRİTİK: sürüş kapalı — onay düğmesi pasif ve gerçeği söyler; lead 'seans başlatılamaz' iki dilde", async () => {
    let u = ciz({ surusKapali: "Neden metni", specs: { ...SPECS, model: "kedi" }, meta: {} });
    let m = metin(u);
    expect(m).toContain("Neden metni");
    expect(m).toContain("Parametreleri inceleyebilir ya da gerekçesiyle reddedebilirsiniz; bu ekrandan seans başlatılamaz.");
    expect(m).toContain("Sürüş kapalı");
    expect(u.getByLabelText("Sürüş kapalı — onay seansı başlatmaz").props.accessibilityState?.disabled).toBe(true);
    u.unmount();
    await enYap();
    u = ciz({ surusKapali: "Neden metni", specs: { ...SPECS, model: "kedi" }, meta: {} });
    m = metin(u);
    expect(m).toContain("You can review the parameters or reject with a reason; a session cannot be started from this screen.");
    expect(m).toContain("Driving off");
    expect(u.getByLabelText("Driving is off — approval does not start a session").props.accessibilityState?.disabled).toBe(true);
  });

  it.each([
    ["fantom", "Sürüş kapalı — onay deneyi başlatmaz", "bu ekrandan deney başlatılamaz", "Onaylarsanız deney bu kipte sürer"],
    ["kedi", "Sürüş kapalı — onay seansı başlatmaz", "bu ekrandan seans başlatılamaz", "Onaylarsanız seans bu kipte sürer"],
  ])("KRİTİK (Y861 · %s): sürüş kapalıyken düğme ve giriş, koşulsuz önerinin uyarısı profilin sözüyle", (model, button, lead, warning) => {
    const u = ciz({ surusKapali: "Neden metni", specs: { ...SPECS, model, kosulsuz: true }, meta: {} });
    expect(u.getByLabelText(button).props.accessibilityState?.disabled).toBe(true);
    expect(metin(u)).toContain(lead);
    expect(metin(u)).toContain(warning);
  });

  it("kedi (araştırma değil): lead 'Otonom seans' ve hasta etiketi; EN 'An autonomous session' / 'Patient'", async () => {
    let m = metin(ciz({ specs: { ...SPECS, model: "kedi", patient_name: "Tekir" }, meta: {} }));
    expect(m).toContain("Seans önerisi");
    expect(m).toContain("Otonom seans onaylanmadan başlamaz. Değerleri inceleyip onaylayın ya da gerekçesiyle reddedin.");
    expect(m).toContain("Hasta");
    expect(m).toContain("Tekir");
    await enYap();
    m = metin(ciz({ specs: { ...SPECS, model: "kedi", patient_name: "Tekir" }, meta: {} }));
    expect(m).toContain("An autonomous session does not start without approval. Review the values and approve, or reject with a reason.");
    expect(m).toContain("Patient");
  });

  it("reddetme formu: etiket (kayda geçer) + yer tutucu iki dilde; gönderilen gerekçe kullanıcı metni (değişmez)", async () => {
    const onReject = jest.fn();
    let u = ciz({ onReject });
    await act(async () => {
      fireEvent.press(u.getByLabelText("Öneriyi reddet"));
    });
    expect(u.getByText("Red gerekçesi (kayda geçer)")).toBeTruthy();
    expect(u.getByPlaceholderText("Örn. lokalizasyon hatalı, duty çok yüksek…")).toBeTruthy();
    u.unmount();
    await enYap();
    u = ciz({ onReject });
    await act(async () => {
      fireEvent.press(u.getByLabelText("Reject the recommendation"));
    });
    expect(u.getByText("Rejection reason (will be recorded)")).toBeTruthy();
    const alan = u.getByPlaceholderText("E.g. localization is wrong, duty is too high…");
    fireEvent.changeText(alan, "Deneme gerekçesi");
    await act(async () => {
      fireEvent.press(u.getByLabelText("Confirm rejection"));
    });
    expect(onReject).toHaveBeenCalledWith("Deneme gerekçesi");
  });
});

describe("AiReviewControls / ReviewBadge", () => {
  it("TR: değerlendirilmedi, düğmeler, form etiketleri; rozet etiketleri göç öncesiyle aynı", async () => {
    const u = render(<AiReviewControls onSubmit={jest.fn()} />);
    expect(u.getByText("Bu yapay zekâ sonucu değerlendirilmedi. Klinik karar hekimindir.")).toBeTruthy();
    expect(u.getByLabelText("Yapay zekâ sonucunu onayla")).toBeTruthy();
    expect(u.getByText("Onayla")).toBeTruthy();
    expect(u.getByText("Reddet")).toBeTruthy();
    expect(u.getByText("Düzelt")).toBeTruthy();
    await act(async () => {
      fireEvent.press(u.getByLabelText("Yapay zekâ sonucunu reddet"));
    });
    expect(u.getByText("Red gerekçesi")).toBeTruthy();
    expect(u.getByPlaceholderText("Örn. klinik bulgularla uyuşmuyor")).toBeTruthy();
    expect(u.getByLabelText("Reddi kaydet")).toBeTruthy();
    expect(u.getByText("Vazgeç")).toBeTruthy();
    expect(["approved", "rejected", "corrected", "x"].map(reviewEtiketi)).toEqual(["Hekim onayladı", "Hekim reddetti", "Hekim düzeltti", ""]);
    expect(kaydedilemediMetni()).toBe("Değerlendirme kaydedilemedi — gerekçeniz korunuyor. Tekrar deneyin.");
    expect(render(<ReviewBadge status="rejected" />).getByText("Hekim reddetti")).toBeTruthy();
  });

  it("EN: değerlendirilmedi, düğmeler, form etiketleri, kayıt hatası; veteriner / hekim terimi", async () => {
    await enYap();
    const onSubmit = jest.fn(async () => false);
    const u = render(<AiReviewControls onSubmit={onSubmit} />);
    expect(u.getByText("This AI result has not been evaluated. The clinical decision belongs to the veterinarian.")).toBeTruthy();
    expect(u.getByLabelText("Approve the AI result")).toBeTruthy();
    expect(u.getByText("Approve")).toBeTruthy();
    expect(u.getByText("Reject")).toBeTruthy();
    expect(u.getByText("Correct")).toBeTruthy();
    await act(async () => {
      fireEvent.press(u.getByLabelText("Correct the AI result"));
    });
    expect(u.getByText("Correct diagnosis / correction")).toBeTruthy();
    expect(u.getByPlaceholderText("E.g. actual diagnosis: idiopathic cystitis")).toBeTruthy();
    expect(u.getByLabelText("Correction description")).toBeTruthy();
    expect(u.getByLabelText("Save correction")).toBeTruthy();
    expect(u.getByText("Cancel")).toBeTruthy();
    fireEvent.changeText(u.getByLabelText("Correction description"), "gerçek teşhis");
    await act(async () => {
      fireEvent.press(u.getByLabelText("Save correction"));
    });
    expect(onSubmit).toHaveBeenCalledWith("corrected", "gerçek teşhis"); // veriye giden durum + not: dilden bağımsız
    expect(u.getByText("The evaluation could not be saved — your reason is preserved. Try again.")).toBeTruthy();
    expect(["approved", "rejected", "corrected"].map(reviewEtiketi)).toEqual(["Veterinarian approved", "Veterinarian rejected", "Veterinarian corrected"]);
  });
});

describe("PemfGateBox", () => {
  const KAPI = (ek: object) => ({ surulebilir: false, pemf_gecerli: true, nedenler: ["n"], mesajlar: [], varsayimlar: [], ...ek });

  it("TR: başlıklar ve rozetler göç öncesiyle aynı; Y369: bağlam satırı YOK", () => {
    let m = metin(render(<PemfGateBox model="fantom" reliable={false} kapi={KAPI({})} />));
    expect(m).toContain("Sonuç bobin sürüşüne kullanılamaz (kabin konumu geçerli — nedenler aşağıda)");
    expect(m).toContain("Tümör tespiti: güvenilir değil"); // UX-043: ayrı satır, ayraçsız
    // Y369: "esas alınmaz" satırı artık D / P / E değerlerinden söz etmez (bölge satırında D / P / E yok); eski Y144 bağlam satırı YOK.
    expect(m).toContain("Bu sonuç bobin sürüşüne esas alınmaz:");
    expect(m).not.toContain("D / P / E");
    expect(m).not.toContain("dozu en çok belirleyen");
    m = metin(render(<PemfGateBox model="petri" kapi={KAPI({ pemf_gecerli: false })} />));
    expect(m).toContain("PEMF girdisi geçersiz");
    expect(m).toContain("Bu sonuç bobin sürüşüne esas alınmaz:");
    expect(m).not.toContain("Dozu en çok belirleyen");
    m = metin(render(<PemfGateBox model="fantom" reliable kapi={KAPI({ surulebilir: true, mesajlar: [{ kod: "k", metin: "Sunucu metni" }] })} />));
    expect(m).toContain("PEMF girdisi geçerli");
    expect(m).toContain("Tümör tespiti: güvenilir");
    expect(m).toContain("Sunucu metni"); // sunucudan gelen metin AYNEN (sunucu dil katmanı ayrı grup)
  });

  it("KRİTİK EN: başlıklar ve rozetler; Y369: bağlam satırı YOK", async () => {
    await enYap();
    let m = metin(render(<PemfGateBox model="fantom" reliable={false} kapi={KAPI({})} />));
    expect(m).toContain("The result cannot be used for coil driving (cabin position is valid — reasons below)");
    expect(m).toContain("Tumor detection: not reliable");
    expect(m).toContain("This result is not used as the basis for coil driving:");
    expect(m).not.toContain("D / P / E");
    expect(m).not.toContain("main dose determinant");
    m = metin(render(<PemfGateBox model="petri" kapi={KAPI({ pemf_gecerli: false })} />));
    expect(m).toContain("PEMF input is invalid");
    expect(m).toContain("This result is not used as the basis for coil driving:");
    expect(m).not.toContain("main dose determinant");
    m = metin(render(<PemfGateBox model="fantom" reliable kapi={KAPI({ surulebilir: true })} />));
    expect(m).toContain("PEMF input is valid");
    expect(m).toContain("Tumor detection: reliable");
    // INC-B-15 (R4a3-T2): UX-043 sonrası EN metinlerde "detection is" YOK → eski iddia boşta geçiyordu. Ölçülmemiş güvenilirlik
    // (reliable null / alan yok) tespit satırı ÇİZMEZ — "NOT reliable" diye gösterilmez.
    const yok = render(<PemfGateBox model="fantom" reliable={null} kapi={KAPI({})} />);
    expect(yok.queryByTestId("pemf-kapisi-tespit")).toBeNull();
    expect(metin(yok)).not.toContain("Tumor detection");
    expect(render(<PemfGateBox model="fantom" kapi={KAPI({})} />).queryByTestId("pemf-kapisi-tespit")).toBeNull();
  });
});

describe("FollowChart", () => {
  const SERI: any = {
    moduleId: "m",
    baslik: "Ağrı skoru",
    birim: "%",
    noktalar: [
      { t: 1, deger: 40, etiket: "01.10" },
      { t: 2, deger: 30, etiket: "02.10" },
    ],
    disaridaKalan: 1,
  };

  it("TR: başlık ve dışarıda kalan notu göç öncesiyle aynı", () => {
    let m = metin(render(<FollowChart seri={SERI} hasta="Mia" />));
    expect(m).toContain("Mia · Ağrı skoru değişimi");
    expect(m).toContain("Yalnız aynı tür analizler karşılaştırılır — 1 farklı analiz grafiğe alınmadı.");
    m = metin(render(<FollowChart seri={{ ...SERI, disaridaKalan: 3 }} hasta="Mia" />));
    expect(m).toContain("3 farklı analiz grafiğe alınmadı.");
    // 2.4.5 #5: ölçüm ve fark dilin ondalık ayracıyla.
    m = metin(render(<FollowChart seri={{ ...SERI, noktalar: [{ t: 1, deger: 29.3, etiket: "01.10" }, { t: 2, deger: 41.62, etiket: "02.10" }] }} hasta="Mia" />));
    expect(m).toMatch(/12,32[\s\S]*29,3[\s\S]*41,62/);
    expect(m).not.toMatch(/\d\.\d\d?%/);
  });

  it("EN: başlık; dışarıda kalan not çoğul biçimleri (1 / 3)", async () => {
    await enYap();
    let m = metin(render(<FollowChart seri={SERI} hasta="Mia" />));
    expect(m).toContain("Mia · Ağrı skoru change");
    expect(m).toContain("Only analyses of the same type are compared — 1 analysis of a different type was not included in the chart.");
    m = metin(render(<FollowChart seri={{ ...SERI, disaridaKalan: 3 }} hasta="Mia" />));
    expect(m).toContain("3 analyses of a different type were not included in the chart.");
  });
});

describe("aipro/* alt bileşenler ve profil tablosu", () => {
  const HEDEFLER = [
    { id: 1, label: "Tümör 1", pxn: [0.3, 0.4], reliability: 0.8 },
    { id: 2, pxn: [0.6, 0.5], reliability: 0.5, secili: false },
  ];

  it("TR: hedef halka / satır etiketleri, kalibrasyon rozeti, model kartları, profil metinleri", () => {
    const h = render(<HedefHalkalari hedefler={HEDEFLER} seciliId={1} onSec={jest.fn()} kutu={{ width: 100, height: 100 }} />);
    expect(h.getByLabelText("Hedef 1 / 2: Tümör 1, güven yüzde 80, seçili")).toBeTruthy();
    expect(h.getByLabelText("Hedef 2 / 2: hedef, güven yüzde 50")).toBeTruthy();
    const l = render(<HedefListesi hedefler={HEDEFLER} seciliId={0} onSec={jest.fn()} />);
    const lm = metin(l);
    expect(lm).toContain("Hedefler (kare üstünden ya da buradan seçin)");
    expect(lm).toContain("Hedef 2");
    expect(lm).toContain("%80");
    expect(l.getByLabelText("Hedef 2 / 2: hedef, güven yüzde 50")).toBeTruthy();
    expect(metin(render(<CalibrationBadge yontem="" />))).toBe("3B konum: henüz ölçülmedi — kamera açılınca ölçülür.");
    expect(metin(render(<CalibrationBadge yontem="pixel" />))).toBe(
      "Konum ölçülemedi — kabin işareti (arka duvardaki kare kod) kadrajda görünmüyor. Kamerayı işaret ve hedef aynı karede kalacak şekilde ayarlayın.",
    );
    const k = metin(
      render(
        <ModelChoiceCards modeller={["fantom", "petri"]} secili="petri" onSec={jest.fn()} kilitli kilitNedeni="K" kurulum={{ fantom: "hazir", petri: "eksik" }} arastirmaAcik={false} />,
      ),
    );
    for (const s of ["Model kurulu", "Araştırma model paketi bu cihazda kurulu değil", "AI Pro sürüşü bu cihazda kapalı — yalnız görüntüleme"]) expect(k).toContain(s);
    expect(k).toContain("Fantom ve petri hedefine AI Pro ile doz verme bu cihazda kapalı. Kamerayı açıp hedefi ve konumu görebilirsiniz; deneyi Deney ekranından elle başlatın.");
    const p = modelProfili("petri");
    expect([p.baslik, p.ozne, p.hedefEtiketi, p.hedefEtiketiKucuk, p.ozneIpucu]).toEqual([
      "Petri Kuyu",
      "petri plakası",
      "Kuyu",
      "kuyu",
      "Plakayı tepsiye düz yerleştirin; kabin kamerasının görüş alanının ortasında olsun.", // AP-B6: sabit kabin kamerası (eski: "kamerayı tepeden tam kadraja alın")
    ]);
    expect(modelProfili("kedi").ozneIpucu).toBe("Kamerayı hastaya doğrultun.");
    expect(modelProfili("fantom").hedefEtiketiKucuk).toBe("tümör");
  });

  it("EN: hedef etiketleri, kalibrasyon rozeti, model kartları, profil metinleri", async () => {
    await enYap();
    const h = render(<HedefHalkalari hedefler={HEDEFLER} seciliId={1} onSec={jest.fn()} kutu={{ width: 100, height: 100 }} />);
    expect(h.getByLabelText("Target 1 / 2: Tümör 1, confidence 80 percent, selected")).toBeTruthy();
    expect(h.getByLabelText("Target 2 / 2: target, confidence 50 percent")).toBeTruthy();
    const l = render(<HedefListesi hedefler={HEDEFLER} seciliId={0} onSec={jest.fn()} />);
    const lm = metin(l);
    expect(lm).toContain("Targets (select on the frame or here)");
    expect(lm).toContain("Target 2");
    expect(lm).toContain("80%");
    expect(metin(render(<CalibrationBadge yontem="" />))).toBe("3D position: not measured yet — it is measured once the camera opens.");
    expect(metin(render(<CalibrationBadge yontem="pixel" />))).toBe(
      "The position could not be measured — the cabin marker (the square code on the back wall) is not visible in the frame. Adjust the camera so that the marker and the target stay in the same frame.",
    );
    const k = metin(
      render(
        <ModelChoiceCards modeller={["fantom", "petri"]} secili="petri" onSec={jest.fn()} kilitli kilitNedeni="K" kurulum={{ fantom: "hazir", petri: "eksik" }} arastirmaAcik={false} />,
      ),
    );
    for (const s of ["Model installed", "The research model package is not installed on this device", "AI Pro driving is off on this device — view only"]) expect(k).toContain(s);
    expect(k).toContain(
      "AI Pro doses for phantom and well plate targets are turned off on this device. You can open the camera and see the target and its position; start the experiment manually from the Experiment screen.",
    );
    const p = modelProfili("petri");
    expect([p.baslik, p.ozne, p.hedefEtiketi, p.hedefEtiketiKucuk, p.ozneIpucu]).toEqual([
      "Well Plate",
      "well plate",
      "Well",
      "well",
      "Place the plate flat on the tray, in the middle of the cabin camera's view.", // AP-B6
    ]);
    expect(modelProfili("kedi").ozneIpucu).toBe("Point the camera at the patient.");
  });
});
