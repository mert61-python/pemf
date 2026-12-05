/**
 * FK1b · Y422 (sahip 05-12: fantom AI Pro sürüşü "2.4.0'da açılsın") — backend fantom sürüşünü AÇIK bildirir
 * (`arastirmaAiProFantomAcik: true`); kilidi gösteren fantom metinleri (rozet "AI Pro sürüşü KAPALI — fantom hattı doğrulanmadı" ve
 * "Fantom hedefine doz ONAYLANAMAZ" notu) KALKTI. Genel (petri) bayrak kapalıyken not yalnız PETRİYİ söyler (TR + EN).
 * Eski backend (alan yok) genel bayrağa düşer — eski not aynen. Eski `ModelSecimKartlari.Tf.fantom.test.tsx`'in yerine.
 * Testler ÇİZİLEN metni ölçer.
 */
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";
import { ModelSecimKartlari } from "@/components/domain/aipro/ModelSecimKartlari";

afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

const ciz = (p: { arastirmaAcik: boolean | null; fantomAcik?: boolean | null; modeller?: ("fantom" | "petri")[] }) =>
  render(
    <ModelSecimKartlari
      modeller={p.modeller ?? ["fantom", "petri"]}
      secili="fantom"
      onSec={() => undefined}
      kurulum={{ fantom: "hazir", petri: "hazir" }}
      arastirmaAcik={p.arastirmaAcik}
      fantomAcik={p.fantomAcik}
    />,
  );

const PETRI_NOTU =
  "Bu sürümde petri hedefine doz ONAYLANAMAZ: 3B konum dönüşümü tezgâhta doğrulanmadı. Kamerayı açıp hedefi ve konumu görebilir, yerleşimi ölçebilirsiniz.";

test("KRITIK: fantom ACIK + petri bayragi KAPALI → yalniz petri karti 'Deneysel', not YALNIZ petriyi soyler", () => {
  const ekran = ciz({ arastirmaAcik: false, fantomAcik: true });
  expect(ekran.getAllByText(/Deneysel/)).toHaveLength(1);
  expect(ekran.getByText(PETRI_NOTU)).toBeTruthy();
  expect(ekran.queryByText(/fantom\/petri/)).toBeNull();
  expect(ekran.queryByText(/AI Pro sürüşü KAPALI/)).toBeNull();
});

test("KARSIT: her ikisi ACIK → rozet ve not YOK", () => {
  const ekran = ciz({ arastirmaAcik: true, fantomAcik: true });
  expect(ekran.queryByText(/Deneysel/)).toBeNull();
  expect(ekran.queryByText(/ONAYLANAMAZ/)).toBeNull();
});

test("KARSIT: eski backend (fantom alani yok) genel bayraga duser — iki kart 'Deneysel', eski fantom/petri notu", () => {
  const kapali = ciz({ arastirmaAcik: false, fantomAcik: null });
  expect(kapali.getAllByText(/Deneysel/)).toHaveLength(2);
  expect(kapali.getByText(/^Bu sürümde fantom\/petri hedefine doz ONAYLANAMAZ/)).toBeTruthy();
});

test("KRITIK: T-f donemi backend (fantom KAPALI, petri ACIK) → fantom karti genel 'Deneysel' rozeti, kaldirilan kilit metni YOK", () => {
  const ekran = ciz({ arastirmaAcik: true, fantomAcik: false });
  expect(ekran.getAllByText(/Deneysel/)).toHaveLength(1);
  expect(ekran.queryByText(/AI Pro sürüşü KAPALI/)).toBeNull();
  expect(ekran.queryByText(/ONAYLANAMAZ/)).toBeNull();
});

test("KARSIT: yalniz petri listelenirken bayrak KAPALI → petri notu", () => {
  const ekran = ciz({ arastirmaAcik: false, fantomAcik: true, modeller: ["petri"] });
  expect(ekran.getByText(PETRI_NOTU)).toBeTruthy();
});

test("KARSIT: bayrak durumu hic verilmezse (bilinmiyor) rozet ve not YOK", () => {
  const ekran = render(<ModelSecimKartlari modeller={["fantom", "petri"]} secili="" onSec={() => undefined} />);
  expect(ekran.queryByText(/Deneysel/)).toBeNull();
  expect(ekran.queryByText(/ONAYLANAMAZ/)).toBeNull();
});

test("EN: fantom ACIK + petri KAPALI → Well Plate notu, Tumor Phantom karti rozetsiz", async () => {
  await act(async () => {
    await i18n.changeLanguage("en");
  });
  const ekran = ciz({ arastirmaAcik: false, fantomAcik: true });
  expect(
    ekran.getByText(
      "In this version a dose for a well plate target CANNOT be approved: the 3D position transform has not been verified on the bench. You can open the camera and see the target and its position, and measure the placement.",
    ),
  ).toBeTruthy();
  expect(ekran.getAllByText(/Experimental/)).toHaveLength(1);
  expect(ekran.queryByText(/phantom\/well plate/)).toBeNull();
});
