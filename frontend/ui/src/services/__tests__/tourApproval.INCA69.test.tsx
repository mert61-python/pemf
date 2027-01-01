// Author: mertaygn, cglrgrkn
/**
 * INC-A-69 (1) — VERİ KAYBI KAPISI: tanıtımda açılan onay penceresi tanıtım kapandıktan sonra onaylanırsa hiçbir şey GERÇEK sunucuya gitmez.
 * Onay penceresi kökte yaşar (ekranlar tanıtım nesliyle yeniden kurulur, pencere ve bekleyen söz kalır); "Tüm Hastaları Sil" gövdesinde örnek kimlik
 * olmadığı için kapalı geçit isteği tanıyamazdı → gerçek hastaların TAMAMI kalıcı silinirdi.
 * GERÇEK platformConfirm + apiPost + tanıtım deposu + ApprovalDialogProvider; sahte olan yalnız ağ.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", websocketUrl: "ws://x" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));

import { Alert, Platform } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { apiPost, platformAlert, platformConfirm } from "@/services/apiClient";
import { performEmergencyStop } from "@/services/emergencyStop";
import { setOnayIsleyici } from "@/services/okBridge";
import { tanitimDeposu } from "@/tutorial/tourCard";
import { tanitimGecidiKur, tanitimGecidiNesli, yazmaKarari } from "@/services/tourGateway";

const DIL = { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" };
const fetchMock = jest.fn(async (_u: string, _i?: RequestInit) => {
  const g = { status: "success", confirmed: true };
  return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => JSON.stringify(g), json: async () => g };
});
const silme = () => fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/patients/delete_all"));
/** Hastalar ekranındaki "Tüm Hastaları Sil" akışı (PatientScreen.handleDeleteAll): onay → istek. */
async function tumunuSil(): Promise<string> {
  if (!(await platformConfirm("Tüm hastaları sil", "Geri alınamaz.", "Hepsini Sil"))) return "vazgeçildi";
  await apiPost("/patients/delete_all", { confirm: "DELETE_ALL" }, null, { silent: true });
  return "gönderildi";
}

const asilOS = Platform.OS;
let bag: () => void;
beforeEach(() => {
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  fetchMock.mockClear();
  bag = tanitimDeposu.seridiBagla();
});
afterEach(() => {
  act(() => bag());
  (Platform as { OS: string }).OS = asilOS;
  setOnayIsleyici(null);
  jest.restoreAllMocks();
});

/** Tanıtımın onay açıkken kapandığı bütün yollar. */
const KAPANISLAR: [string, () => unknown][] = [
  ["şeritten [Tanıtımdan çık]", () => tanitimDeposu.kapat("kullanici")],
  ["gerçek kart çalışmaya başladı", () => tanitimDeposu.kapat("gercekKart")],
  ["GERÇEK ACİL DURDUR", () => performEmergencyStop()],
  ["kapandı ve yeniden açıldı", () => { tanitimDeposu.kapat("kullanici"); tanitimDeposu.ac(null, DIL); }],
];

describe("web — uygulama içi pencere", () => {
  beforeEach(() => {
    (Platform as { OS: string }).OS = "web";
    render(<ApprovalDialogProvider><></></ApprovalDialogProvider>);
  });

  it.each(KAPANISLAR)("KRİTİK: onay açıkken tanıtım kapandı (%s) → pencere kapanır, söz 'vazgeç', silme isteği 0", async (_ad, kapat) => {
    tanitimDeposu.ac(null, DIL);
    let sonuc!: Promise<string>;
    await act(async () => void (sonuc = tumunuSil()));
    expect(screen.getByTestId("onay-penceresi-baslik")).toBeTruthy();
    await act(async () => void (await kapat()));
    expect(screen.queryByTestId("onay-penceresi")).toBeNull();
    await expect(sonuc).resolves.toBe("vazgeçildi");
    expect(silme()).toHaveLength(0);
  });

  it("KRİTİK: tersi — gerçekte açılan onay, tanıtım açılınca da geçersizdir (gerçek soru örnek ekranda yanıtlanmaz)", async () => {
    let sonuc!: Promise<string>;
    await act(async () => void (sonuc = tumunuSil()));
    await act(async () => void tanitimDeposu.ac(null, DIL));
    await expect(sonuc).resolves.toBe("vazgeçildi");
    expect(screen.queryByTestId("onay-penceresi")).toBeNull();
  });

  it("KARŞIT: UYARI penceresi kapanmaz (okunmamış güvenlik uyarısı kaybolmaz); sıradaki bekleyen onay ise düşer", async () => {
    tanitimDeposu.ac(null, DIL);
    let sonuc!: Promise<string>;
    await act(async () => {
      platformAlert("Durdurma onaylanamadı", "Bobinler hâlâ çalışıyor olabilir.");
      sonuc = tumunuSil();
    });
    await act(async () => tanitimDeposu.kapat("gercekKart"));
    expect(screen.getByTestId("onay-penceresi-baslik").props.children).toBe("Durdurma onaylanamadı");
    await expect(sonuc).resolves.toBe("vazgeçildi");
    await act(async () => fireEvent.press(screen.getByTestId("onay-penceresi-onay")));
    expect(screen.queryByTestId("onay-penceresi")).toBeNull();
    expect(silme()).toHaveLength(0);
  });

  it("KARŞIT: tanıtım hiç açılmadıysa / kapandıktan SONRA sorulan onay olağan çalışır — istek gider", async () => {
    tanitimDeposu.ac(null, DIL);
    tanitimDeposu.kapat("kullanici");
    let sonuc!: Promise<string>;
    await act(async () => void (sonuc = tumunuSil()));
    const now = Date.now();
    jest.spyOn(Date, "now").mockImplementation(() => now + 400); // soru, açıldıktan 400 ms sonra yanıt alır (2.4.5)
    await act(async () => fireEvent.press(screen.getByTestId("onay-penceresi-onay")));
    await expect(sonuc).resolves.toBe("gönderildi");
    expect(silme()).toHaveLength(1);
  });
});

it("KRİTİK: ACİL DURDUR geçtiği AN bekleyen onaylar geçersizleşir — geçit, deponun kapanmasını beklemez", () => {
  tanitimGecidiKur({ yanitla: () => undefined, acilDurdurGecti: () => undefined }); // kendini kapatmayan depo
  const once = tanitimGecidiNesli();
  expect(yazmaKarari("POST", "/hardware/emergency_stop", {}, true)).toBeUndefined();
  expect(tanitimGecidiNesli()).toBeGreaterThan(once);
  expect(yazmaKarari("POST", "/hardware/selftest", {}, false)).toBeUndefined(); // geçit kapalı → istek gerçeğe
});

describe("telefon — yerli Alert kapatılamaz, yanıtı nesille karşılaştırılır", () => {
  let dugmeler: { onPress?: () => void }[];
  beforeEach(() => {
    jest.spyOn(Alert, "alert").mockImplementation((_b, _m, d) => void (dugmeler = d as typeof dugmeler));
  });

  it.each(KAPANISLAR)("KRİTİK: onay açıkken tanıtım kapandı (%s), sonra ONAYLANDI → silme isteği 0", async (_ad, kapat) => {
    tanitimDeposu.ac(null, DIL);
    const sonuc = tumunuSil();
    await kapat();
    dugmeler[1].onPress!();
    await expect(sonuc).resolves.toBe("vazgeçildi");
    expect(silme()).toHaveLength(0);
  });

  it("KARŞIT: tanıtım durumu değişmediyse onay geçer; gerçek kullanımda istek gider", async () => {
    const sonuc = tumunuSil();
    dugmeler[1].onPress!();
    await expect(sonuc).resolves.toBe("gönderildi");
    expect(silme()).toHaveLength(1);
  });
});
