/**
 * FK1b · Y422 (sahip 05-12: fantom AI Pro sürüşü "2.4.0'da açılsın") — backend fantom sürüşünü AÇIK bildirir
 * (`arastirmaAiProFantomAcik: true`); kilidi gösteren fantom metinleri (rozet "AI Pro sürüşü KAPALI — fantom hattı doğrulanmadı" ve
 * "Fantom hedefine doz ONAYLANAMAZ" notu) KALKTI. Genel (petri) bayrak kapalıyken not yalnız PETRİYİ söyler (TR + EN).
 * Eski backend (alan yok) genel bayrağa düşer — eski not aynen. Eski `ModelChoiceCards.Tf.fantom.test.tsx`'in yerine.
 * Testler ÇİZİLEN metni ölçer.
 */
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";
import { ModelChoiceCards } from "@/components/domain/aipro/ModelChoiceCards";

afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

const ciz = (p: { arastirmaAcik: boolean | null; fantomAcik?: boolean | null; modeller?: ("fantom" | "petri")[] }) =>
  render(
    <ModelChoiceCards
      modeller={p.modeller ?? ["fantom", "petri"]}
      secili="fantom"
      onSec={() => undefined}
      kurulum={{ fantom: "hazir", petri: "hazir" }}
      arastirmaAcik={p.arastirmaAcik}
      fantomAcik={p.fantomAcik}
    />,
  );

const PETRI_NOTU =
  "Petri hedefine AI Pro ile doz verme bu cihazda kapalı. Kamerayı açıp hedefi ve konumu görebilirsiniz; deneyi Deney ekranından elle başlatın.";
/** Kapatılmış cihazın kart rozeti; ürünün varsayılanında hiçbir kartta yok (2.4.5 #55 · Y805). */
const ROZET = "AI Pro sürüşü bu cihazda kapalı — yalnız görüntüleme";
/** Kalkan sözler: bayrak bilerek kapatılsa bile geri gelmez. */
const KALKAN = /Deneysel|tezgâhta doğrulanmadı|Bu sürümde/;

test("KRITIK: fantom ACIK + petri bayragi KAPALI → yalniz petri karti rozetli, not YALNIZ petriyi soyler", () => {
  const ekran = ciz({ arastirmaAcik: false, fantomAcik: true });
  expect(ekran.getAllByText(ROZET)).toHaveLength(1);
  expect(ekran.queryByText(KALKAN)).toBeNull();
  expect(ekran.getByText(PETRI_NOTU)).toBeTruthy();
  expect(ekran.queryByText(/^Fantom ve petri/)).toBeNull();
  expect(ekran.queryByText(/AI Pro sürüşü KAPALI/)).toBeNull();
});

test("KARSIT: her ikisi ACIK → rozet ve not YOK", () => {
  const ekran = ciz({ arastirmaAcik: true, fantomAcik: true });
  expect(ekran.queryByText(ROZET)).toBeNull();
  expect(ekran.queryByText(/bu cihazda kapalı/)).toBeNull();
  expect(ekran.queryByText(KALKAN)).toBeNull();
});

test("KARSIT: eski backend (fantom alani yok) genel bayraga duser — iki kart rozetli, fantom + petri notu", () => {
  const kapali = ciz({ arastirmaAcik: false, fantomAcik: null });
  expect(kapali.getAllByText(ROZET)).toHaveLength(2);
  expect(kapali.queryByText(KALKAN)).toBeNull();
  expect(kapali.getByText(/^Fantom ve petri hedefine AI Pro ile doz verme bu cihazda kapalı/)).toBeTruthy();
});

test("KRITIK: T-f donemi backend (fantom KAPALI, petri ACIK) → fantom karti genel rozetli, kaldirilan kilit metni YOK", () => {
  const ekran = ciz({ arastirmaAcik: true, fantomAcik: false });
  expect(ekran.getAllByText(ROZET)).toHaveLength(1);
  expect(ekran.queryByText(/AI Pro sürüşü KAPALI/)).toBeNull();
  expect(ekran.queryByText(/doz verme bu cihazda kapalı/)).toBeNull();
});

test("KARSIT: yalniz petri listelenirken bayrak KAPALI → petri notu", () => {
  const ekran = ciz({ arastirmaAcik: false, fantomAcik: true, modeller: ["petri"] });
  expect(ekran.getByText(PETRI_NOTU)).toBeTruthy();
});

test("KARSIT: bayrak durumu hic verilmezse (bilinmiyor) rozet ve not YOK", () => {
  const ekran = render(<ModelChoiceCards modeller={["fantom", "petri"]} secili="" onSec={() => undefined} />);
  expect(ekran.queryByText(ROZET)).toBeNull();
  expect(ekran.queryByText(/bu cihazda kapalı/)).toBeNull();
  expect(ekran.queryByText(KALKAN)).toBeNull();
});

test("EN: fantom ACIK + petri KAPALI → Well Plate notu, Tumor Phantom karti rozetsiz", async () => {
  await act(async () => {
    await i18n.changeLanguage("en");
  });
  const ekran = ciz({ arastirmaAcik: false, fantomAcik: true });
  expect(
    ekran.getByText(
      "AI Pro doses for a well plate target are turned off on this device. You can open the camera and see the target and its position; start the experiment manually from the Experiment screen.",
    ),
  ).toBeTruthy();
  expect(ekran.getAllByText("AI Pro driving is off on this device — view only")).toHaveLength(1);
  expect(ekran.queryByText(/Experimental|not been verified on the bench/)).toBeNull();
  expect(ekran.queryByText(/phantom and well plate/)).toBeNull();
});
