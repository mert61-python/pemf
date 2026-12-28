// Author: mertaygn, cglrgrkn
/**
 * BG13 (gerçek kullanıcı denemesi V10) — Hastalar'da "ayse" 0 sonuç veriyordu ("ayşe" bulur); hekim hastayı yok sanıp ikinci kez kaydedebilirdi.
 * Hastalar listesi ve Seans / Teşhis'teki hasta seçici: önce tam eşleşen, altında "Benzer yazılışlar". GERÇEK: iki yüzey + arama kuralı.
 */
import { ARASTIRMA, HASTA, VET, type Hasta, type Kip } from "./hastaEkraniAparati";

let mockKip: Kip = VET;
let mockListe: Hasta[] = [];
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => (yol.startsWith("/patients") ? { status: "success", data: mockListe, total: mockListe.length } : null)),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => false),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:18000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
const mockOp = { operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false };
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => mockOp }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockKip }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ wsConnected: true }) }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { OrnekSecici } from "@/components/domain/PatientGate";
import { AppNavProvider } from "@/context/AppNavContext";
import { PatientScreen } from "@/screens/PatientScreen";

const T = (k: string) => String((i18n.t as any)(k));
const ciz = async (ekran: React.ReactElement) => {
  const u = render(<AppNavProvider navigateTo={jest.fn()}>{ekran}</AppNavProvider>);
  await act(async () => {});
  return u;
};
type Ekran = Awaited<ReturnType<typeof ciz>>;
const kutu = (u: Ekran) => u.queryByLabelText(T("hasta.kapi.araEtiketi")) ?? u.getByLabelText(T("hasta.liste.araEtiketi"));
const ara = (u: Ekran, q: string) => fireEvent.changeText(kutu(u), q);
/** Ekrandaki satırlar yukarıdan aşağı: hasta adları ve ara başlık. */
const sira = (u: Ekran, adlar: string[]) => {
  const hepsi: string[] = [];
  const gez = (d: any) => {
    if (typeof d === "string") { if (adlar.includes(d) || d === T("hasta.liste.benzerYazilis")) hepsi.push(d); return; }
    if (Array.isArray(d)) { d.forEach(gez); return; }
    if (d) gez(d.children ?? null);
  };
  gez(u.toJSON());
  return hepsi;
};
const ADLAR = ["Ayşe", "Ayse", "Karabaş", "Pamuk"];

beforeEach(() => {
  mockKip = VET;
  mockListe = [HASTA("1", "Ayşe", { owner: "Can" }), HASTA("2", "Karabaş", { owner: "Can" }), HASTA("3", "Ayse", { owner: "Can" }), HASTA("4", "Pamuk", { owner: "Şule" })];
});

describe.each([["Hastalar", <PatientScreen key="h" />], ["hasta seçici", <OrnekSecici key="s" onKapat={jest.fn()} />]])("%s", (_ad, ekran) => {
  it("KRİTİK: 'ayse' yazınca önce 'Ayse', altında başlıkla 'Ayşe'", async () => {
    const u = await ciz(ekran);
    ara(u, "ayse");
    expect(sira(u, ADLAR)).toEqual(["Ayse", T("hasta.liste.benzerYazilis"), "Ayşe"]);
  });

  it("birden çok benzer yazılış tek başlık altında, listedeki sırasıyla", async () => {
    mockListe = [HASTA("1", "Şeker", { owner: "Can" }), HASTA("2", "Pamuk", { owner: "Can" }), HASTA("3", "Şekerpare", { owner: "Can" })];
    const u = await ciz(ekran);
    ara(u, "seker");
    expect(sira(u, ["Şeker", "Şekerpare", "Pamuk"])).toEqual([T("hasta.liste.benzerYazilis"), "Şeker", "Şekerpare"]);
  });

  it("KRİTİK: tam eşleşen yokken de benzer yazılış bulunur; 'eşleşme yok' denmez", async () => {
    const u = await ciz(ekran);
    ara(u, "karabas");
    expect(sira(u, ADLAR)).toEqual([T("hasta.liste.benzerYazilis"), "Karabaş"]);
    expect(u.queryByText(T("hasta.kapi.eslesmeYok"))).toBeNull();
    expect(u.queryByText(T("hasta.liste.aramaBos"))).toBeNull();
  });

  it("KARŞIT: benzer yazılış yokken başlık çizilmez; hiç eşleşmeyen aramada ileti durur", async () => {
    const u = await ciz(ekran);
    expect(sira(u, ADLAR)).toEqual(["Ayşe", "Karabaş", "Ayse", "Pamuk"]);
    ara(u, "pamuk");
    expect(sira(u, ADLAR)).toEqual(["Pamuk"]);
    ara(u, "zeytin");
    expect(sira(u, ADLAR)).toEqual([]);
    expect(u.queryByText(T("hasta.kapi.eslesmeYok")) ?? u.queryByText(T("hasta.liste.aramaBos"))).not.toBeNull();
  });
});

it("Hastalar: sahip adında da benzer yazılış aranır; sayaç ikisini birden sayar", async () => {
  const u = await ciz(<PatientScreen />);
  ara(u, "sule");
  expect(sira(u, ADLAR)).toEqual([T("hasta.liste.benzerYazilis"), "Pamuk"]);
  ara(u, "ayse");
  expect(u.getByTestId("hasta-sayac").props.children).toBe(String((i18n.t as any)("hasta.liste.gosterilen", { gosterilen: 2, count: 4 })));
});

it("Hastalar: 'daha fazla göster' sınırı iki kademeyi birlikte sayar", async () => {
  mockListe = [...Array.from({ length: 59 }, (_, i) => HASTA(`t${i}`, `Kaya ${i}`)), HASTA("b1", "Kâya X"), HASTA("b2", "Kâya Y")];
  const u = await ciz(<PatientScreen />);
  ara(u, "kaya");
  expect(u.queryByText("Kâya X")).not.toBeNull();
  expect(u.queryByText("Kâya Y")).toBeNull();
  fireEvent.press(u.getByText(String((i18n.t as any)("hasta.dahaFazla.metin", { count: 1 }))));
  expect(u.queryByText("Kâya Y")).not.toBeNull();
  expect(u.getAllByTestId("hasta-benzer")).toHaveLength(1);
});

it("araştırmada da aynı kural", async () => {
  mockKip = ARASTIRMA;
  mockListe = [HASTA("1", "Örnek Şişe")];
  const u = await ciz(<OrnekSecici onKapat={jest.fn()} />);
  ara(u, "ornek sise");
  expect(sira(u, ["Örnek Şişe"])).toEqual([T("hasta.liste.benzerYazilis"), "Örnek Şişe"]);
});
