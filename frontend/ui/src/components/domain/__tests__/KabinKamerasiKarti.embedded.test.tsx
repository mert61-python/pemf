// Author: mertaygn, cglrgrkn
/** Adını çağıran söylüyorsa ("Kabin kamerası" açılır düğmesi, petri / fantom) kart başlıksız ve çerçevesiz çizilir; içeriği aynıdır. */
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(async () => ({ secili: null })), apiPost: jest.fn(), KAMERA_TIMEOUT_MS: 1 }));

import { StyleSheet } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import i18n from "i18next";
import { KabinKamerasiKarti } from "@/components/domain/KabinKamerasiKarti";
import { apiGet, apiPost } from "@/services/apiClient";

const title = () => screen.queryAllByText(i18n.t("ayarlar.kabinKamerasi.baslik")).length;
const border = () => (StyleSheet.flatten(screen.getByTestId("kabin-kamerasi-bolumu").props.style) as { borderWidth?: number }).borderWidth ?? 0;

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

it("`basliksiz`: ikinci başlık ve ikinci çerçeve yok; seçim ve tarama yerinde. KARŞIT: tek başına ikisi de var", async () => {
  const u = render(<KabinKamerasiKarti basliksiz />);
  await screen.findByTestId("kabin-kamerasi-secilmedi");
  expect([title(), border()]).toEqual([0, 0]);
  expect(screen.getByTestId("kabin-kamerasi-tara")).toBeTruthy();
  u.unmount();
  render(<KabinKamerasiKarti />);
  await screen.findByTestId("kabin-kamerasi-secilmedi");
  expect([title(), border()]).toEqual([1, 1]);
});

const answer = (veri: object) => (apiGet as jest.Mock).mockResolvedValueOnce(veri);
const selected = () => screen.getByTestId("kabin-kamerasi-secili").props.children;

it("kamera kimlik numarasını vermezse yerine '?' yazar: takılı değilken, takılıyken ve tarama listesinde", async () => {
  const secili = { indeks: 0, kaynak: "ayar", kimlik: { ad: "FHD Camera" } };
  answer({ secili, bagli: false });
  const u = render(<KabinKamerasiKarti />);
  await screen.findByTestId("kabin-kamerasi-secili");
  expect(selected()).toBe(T("ayarlar.kabinKamerasi.seciliKameraBagliDegil", { ad: "FHD Camera", vidpid: "?" }));
  u.unmount();
  answer({ secili, bagli: true, guncelIndeks: 2 });
  render(<KabinKamerasiKarti />);
  await screen.findByTestId("kabin-kamerasi-secili");
  expect(selected()).toBe(T("ayarlar.kabinKamerasi.seciliKameraAdli", { indeks: 2, ad: "FHD Camera", vidpid: "?" }));
  (apiPost as jest.Mock).mockResolvedValueOnce({ kameralar: [{ indeks: 2, ad: "FHD Camera", genislik: 1920, yukseklik: 1080 }], secili, bagli: true, guncelIndeks: 2 });
  fireEvent.press(screen.getByTestId("kabin-kamerasi-tara"));
  await screen.findByTestId("kabin-kamerasi-aday-2");
  expect(screen.queryAllByText(T("ayarlar.kabinKamerasi.kameraAdiTam", { indeks: 2, ad: "FHD Camera", vidpid: "?" }))).toHaveLength(1);
});

it("`satir`: başlık, seçili kamera ve tarama tek satırda, uzun açıklama yok; `cercevesiz` çerçeveyi kaldırır, başlık kalır", async () => {
  answer({ secili: { indeks: 1, kaynak: "ayar" } });
  const u = render(<KabinKamerasiKarti satir cercevesiz />);
  await screen.findByTestId("kabin-kamerasi-secili");
  const direction = () => (StyleSheet.flatten((screen.getByTestId("kabin-kamerasi-bolumu").children[0] as { props: { style: object } }).props.style) as { flexDirection?: string }).flexDirection;
  expect([title(), border(), direction()]).toEqual([1, 0, "row"]);
  expect(selected()).toBe(T("ayarlar.kabinKamerasi.seciliKamera", { indeks: 1 }));
  expect(screen.getByTestId("kabin-kamerasi-tara")).toBeTruthy();
  expect(screen.queryAllByText(T("ayarlar.kabinKamerasi.aciklama"))).toHaveLength(0);
  u.unmount();
  answer({ secili: null });
  render(<KabinKamerasiKarti satir />);
  await screen.findByTestId("kabin-kamerasi-secilmedi");
  expect([title(), border()]).toEqual([1, 1]);
});
