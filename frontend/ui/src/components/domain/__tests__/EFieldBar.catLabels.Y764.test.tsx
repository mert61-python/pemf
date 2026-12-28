// Author: mertaygn, cglrgrkn
/**
 * Y764 (2.4.4, kedi AI Pro sürüşü açıldı): canlı alan kartı kedi seansında "Tümör / Sağlıklı" DEMEZ. Kart şimdiye dek yalnız petri ve
 * fantom seansında çizilirdi; kedide aynı etiketler hekime hayvanda tümör varmış gibi okunuyordu (28-12 deneme görüntüsü).
 *   Tüm Vücut → tek satır (çevresi yok; bobinler durunca sunucu çevreye 0 yazar, satır yine çıkmaz) · organ → hedef organ / vücudun kalanı.
 */
import { render } from "@testing-library/react-native";

const mockLive: { snapshot: any } = { snapshot: null };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));

import { StyleSheet } from "react-native";
import { colors } from "@/theme/tokens";
import { EFieldBar } from "../EFieldBar";

const ciz = (over: Record<string, unknown>) => {
  mockLive.snapshot = {
    eField: { healthy: null, cancer: 0.0562, avg: 0.0562, activeCoils: 7, achievedB_T: null, dutySum: 1.57, kaynak: "cst", ortam: "hava", ts: Date.now() / 1000, ...over },
  };
  return render(<EFieldBar />);
};
const yok = (u: ReturnType<typeof render>, ...m: (string | RegExp)[]) => m.forEach((x) => expect(u.queryByText(x)).toBeNull());

it("Tüm Vücut: tek satır 'Tüm vücut'; tümör / sağlıklı sözü hiçbir yerde yok", () => {
  const u = ciz({ kip: "KEDI_TV" });
  expect(u.getByText("Tüm vücut")).toBeTruthy();
  expect(u.getByText("0,0562")).toBeTruthy();
  yok(u, /tümör/i, "Sağlıklı", "Vücudun kalanı", "—");
  expect(u.getByTestId("efield-cst").props.children).toBe(
    "Havada hesaplanan değer. Hayvanın dokusundaki değer çok daha düşüktür. Elektrik alanı doğrudan ölçülmedi.",
  );
});

it("Tüm Vücut, bobinler durdu (sunucu çevreye 0 yazar): çevre satırı yine çıkmaz", () => {
  const u = ciz({ kip: "KEDI_TV", healthy: 0, cancer: 0, activeCoils: 0 });
  expect(u.getByText("Bobinler durdu — alan üretilmiyor.")).toBeTruthy();
  yok(u, /tümör/i, "Sağlıklı", "Vücudun kalanı");
});

it("organ hedefi: 'Hedef organ' ve 'Vücudun kalanı', oran yorumu kalır", () => {
  const u = ciz({ kip: "KEDI_ORGAN", healthy: 0.04, cancer: 0.06 });
  expect(u.getByText("Hedef organ")).toBeTruthy();
  expect(u.getByText("Vücudun kalanı")).toBeTruthy();
  expect(u.getByTestId("efield-oran")).toBeTruthy();
  yok(u, /tümör/i, "Sağlıklı", "Tüm vücut");
});

it("fantom seansı değişmedi: 'Tümör' / 'Sağlıklı'", () => {
  const u = ciz({ kip: "FANTOM", healthy: 0.04 });
  expect(u.getByText("Tümör")).toBeTruthy();
  expect(u.getByText("Sağlıklı")).toBeTruthy();
});

it("KRİTİK: karşılaştıracağı değer olmayan tek satırda çubuk YOK, sayı kalır (hep dolu ve kırmızı görünürdü)", () => {
  for (const tek of [{ kip: "KEDI_TV" }, { kip: "TUM_PETRI", ortam: "kuyu" }]) {
    const u = ciz(tek);
    expect(u.getByText("0,0562")).toBeTruthy();
    expect(u.queryAllByTestId("efield-cubuk")).toHaveLength(0);
    u.unmount();
  }
});

it("KARŞIT: iki değerde ikisinin de çubuğu var, uzunlukları sayılarının oranında; kırmızı kullanılmaz", () => {
  const u = ciz({ kip: "KEDI_ORGAN", healthy: 0.03, cancer: 0.06 });
  const cubuk = u.getAllByTestId("efield-cubuk").map((b) => StyleSheet.flatten((b.children[0] as { props: { style: object } }).props.style) as { width: string; backgroundColor: string });
  expect(cubuk.map((b) => b.width)).toEqual(["100%", "50%"]);
  expect(cubuk.map((b) => b.backgroundColor)).toEqual([colors.accent, colors.data]);
});
