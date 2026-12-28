// Author: mertaygn, cglrgrkn
/**
 * SHP-14 j (sahip 21-12 telefon turu, istem 136 G5-K) — Türkçede bobin durumu İngilizce "Offline" yazıyordu → "Bağlı değil".
 * Aynı anahtar (`kontrol.bobin.offline`) Ana Ekran bobin tablosunda (CoilTable) ve Kontrol › Manuel bobin panelinde (CoilParameterPanel) çizilir.
 * TR DEĞİŞTİ: "Offline" → "Bağlı değil" (EN "Offline" aynen).
 */
import { act, render } from "@testing-library/react-native";
import { CoilTable } from "@/components/domain/CoilTable";
import { CoilStatus } from "@/types/domain";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";

const depo = { setItem: async () => undefined };
const kopuk: CoilStatus = {
  id: 3,
  connected: false,
  running: false,
  frequencyHz: 0,
  dutyCycle: 0,
  magneticMt: 0,
  objectTemp: 0,
  ambientTemp: 0,
  currentA: 0,
  stm32Driven: true,
  measuredFields: [],
};

afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

describe("SHP-14 j — bağlı olmayan bobin Türkçede 'Bağlı değil'", () => {
  it("TR: rozet 'Bağlı değil'; İngilizce 'Offline' YOK", () => {
    const u = render(<CoilTable coils={[kopuk]} />);
    expect(u.queryByText("Bağlı değil")).not.toBeNull();
    expect(u.queryByText("Offline")).toBeNull();
  });

  it("EN: rozet 'Offline' (İngilizce değişmedi)", async () => {
    __bayrakTestiAyarla(true);
    await act(async () => {
      await dilSec("en", depo);
    });
    const u = render(<CoilTable coils={[kopuk]} />);
    expect(u.queryByText("Offline")).not.toBeNull();
  });
});
