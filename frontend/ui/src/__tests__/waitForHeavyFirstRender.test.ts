// 2.4.5 #G6 — `waitFor` / `findBy…` dolu makinede ağır ilk çizimi "zaman aşımı" saymaz; hiç gelmeyen sonuç yine kırmızı kalır.
// Kütüphane süre dolunca koşula son kez bakmadan düşer. Ekranın ilk çizimi iki ağır parçaya bölününce (veri gelir, liste çizilir) varsayılan
// 1 sn işlemciye gidiyordu: 189 süitin ölçümünde 1 sn'ye yaklaşan bütün beklemeler çizimin işlemci süresiydi, ürünün gecikmesi değil.
import { waitFor } from "@testing-library/react-native";

function busy(ms: number) {
  const end = performance.now() + ms;
  while (performance.now() < end);
}

it("KRİTİK: ilk çizimin iki ağır parçası toplam 1 sn'yi aşınca test düşmez", async () => {
  let drawn = false;
  setTimeout(() => {
    busy(650);
    setTimeout(() => {
      busy(650);
      setTimeout(() => (drawn = true), 60);
    }, 60);
  }, 0);
  await waitFor(() => expect(drawn).toBe(true));
});

describe("sahte saatle sınır", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("KARŞIT: koşul sağlanınca hemen döner; hiç sağlanmazsa 5 sn'de düşer", async () => {
    const start = Date.now();
    await waitFor(() => expect(1).toBe(1));
    expect(Date.now() - start).toBeLessThan(200);
    await expect(waitFor(() => expect("gelmedi").toBe("geldi"))).rejects.toThrow("gelmedi");
    expect(Date.now() - start).toBeGreaterThanOrEqual(5000);
    expect(Date.now() - start).toBeLessThan(5500);
  });
});
