// Author: mertaygn, cglrgrkn
/**
 * SHP-5 (sahip + koordinatör 21-12 telefon testi `4_klavye_1.png` · R243 E:G4b) — "Cihaza bağlanın" penceresi, neden = EŞLEŞTİRİLMEMİŞ:
 * kod gerekirken pencere hâlâ "Aynı Wi-Fi'de misiniz? … yeniden aramak yeterlidir — kod gerekmez" kutusunu + "farklı ağdaysanız" ayracını
 * gösteriyordu (yanıltıcı) ve kod alanını aşağı itiyordu; örnek kod 6 karakter (kod 8), metin "8 ya da 6".
 * SÖZLEŞME: eşleştirilmemiş nedeniyle → yalnız kod girişi (kutu + ayraç YOK); nedensiz (bulunamadı) açılışta iki yol da AYNEN; neden
 * SONRADAN gelirse (rehber açıkken 401 / 403 sinyali) kutu + ayraç kalkar (geç gelen veri); örnek kod gerçek uzunlukta (`KOD_MAX_UZUNLUK`),
 * metin tek sayı; "Cihaza Bağlan" kod alanının HEMEN altında (ipucundan önce). Gerçek telefon → TELEFONDA-BAK-e (adb karesi).
 */
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, reconnect: jest.fn(), wsConnected: false }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/services/agTanisi", () => ({ agTanisiYap: async () => ({ durum: "bilinmiyor" }), taniMesaji: () => null }));

import React from "react";
import { TextInput } from "react-native";
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";

import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";
import { KOD_MAX_UZUNLUK } from "@/services/pairing";

const KUTU = "eslesme-rehberi-ayni-wifi";
const AYIRAC = "eslesme-rehberi-ayirac";

it("KRİTİK SHP-5: eşleştirilmemiş → 'Aynı Wi-Fi'de misiniz? … kod gerekmez' kutusu, 'Yeniden Dene' ve 'farklı ağdaysanız' ayracı YOK", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />);
  await act(async () => {});
  expect(u.queryByTestId(KUTU)).toBeNull();
  expect(u.queryByTestId(AYIRAC)).toBeNull();
  expect(u.queryByText(i18n.t("ayarlar.eslestirmeRehberi.gecici"))).toBeNull(); // "— kod gerekmez" yanıltması
  expect(u.queryByText(i18n.t("ayarlar.eslestirmeRehberi.yenidenDene"))).toBeNull();
  expect(u.getByText(i18n.t("ayarlar.eslestirmeRehberi.eslesmemis"))).toBeTruthy();
  expect(u.getByTestId("eslesme-rehberi-kod")).toBeTruthy();
});

it("KARŞIT SHP-5: nedensiz (bulunamadı) açılışta İKİ YOL da yerinde — kutu + Yeniden Dene + ayraç", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  expect(u.queryByTestId(KUTU)).not.toBeNull();
  expect(u.queryByTestId(AYIRAC)).not.toBeNull();
  expect(u.queryByText(i18n.t("ayarlar.eslestirmeRehberi.yenidenDene"))).not.toBeNull();
});

it("KRİTİK SHP-5 (geç gelen veri): rehber açıkken 'eşleştirilmemiş' sinyali SONRADAN gelirse kutu + ayraç kalkar, giriş metni değişir", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  expect(u.queryByTestId(KUTU)).not.toBeNull();
  u.rerender(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />);
  await act(async () => {});
  expect(u.queryByTestId(KUTU)).toBeNull();
  expect(u.queryByTestId(AYIRAC)).toBeNull();
  expect(u.getByText(i18n.t("ayarlar.eslestirmeRehberi.eslesmemis"))).toBeTruthy();
});

it.each(["tr", "en"])("KRİTİK INC-E-19 (%s): Ayarlar'daki uzaktan bağlanma kutusunun örnek kodu da GERÇEK uzunlukta (eskiden A3F9K2 — 6)", (dil) => {
  const ipucu = i18n.getFixedT(dil)("ayarlar.eslestirme.uzakBaglanIpucu");
  const ornekler = ipucu.match(/\b[A-Z0-9]{4,}\b/g) ?? [];
  expect(ornekler).toHaveLength(1);
  const [ornek = ""] = ornekler;
  expect(ornek.length).toBe(KOD_MAX_UZUNLUK);
  expect(ornek).toBe(i18n.getFixedT(dil)("ayarlar.eslestirmeRehberi.kodOrnek").split(/\s+/).pop()); // rehberle AYNI örnek
});

it.each(["tr", "en"])("SHP-5: örnek kod GERÇEK uzunlukta (%s) ve açıklama TEK sayı söyler", async (dil) => {
  const t = i18n.getFixedT(dil);
  const ornek = t("ayarlar.eslestirmeRehberi.kodOrnek");
  const kod = ornek.split(/\s+/).pop() ?? "";
  expect(kod).toMatch(/^[A-Z0-9]+$/);
  expect(kod.length).toBe(KOD_MAX_UZUNLUK); // eskiden A3F9K2 (6) — kod 8
  expect(kod).not.toMatch(/[01OIL]/); // cihazın kod alfabesinde olmayan harf / rakam örnekte de yok
  const aciklama = t("ayarlar.eslestirmeRehberi.ekranAciklama");
  expect(aciklama).toContain(String(KOD_MAX_UZUNLUK));
  expect(aciklama).not.toMatch(/\b6\b/); // "8 ya da 6" / "8- or 6-" YOK
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />);
  await act(async () => {});
  expect(u.UNSAFE_getByType(TextInput).props.placeholder).toBe(i18n.t("ayarlar.eslestirmeRehberi.kodOrnek"));
});

it("KRİTİK SHP-5: 'Cihaza Bağlan' kod alanının HEMEN altında — alanla ipucu arasında (klavye itince alanla birlikte kalkar)", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />);
  await act(async () => {});
  const metinler = JSON.stringify(u.toJSON());
  const iAlan = metinler.indexOf("eslesme-rehberi-kod");
  const iDugme = metinler.indexOf(i18n.t("ayarlar.eslestirme.baglan"));
  const iIpucu = metinler.indexOf(i18n.t("ayarlar.eslestirmeRehberi.kimlikIpucu", { max: KOD_MAX_UZUNLUK }));
  expect(iAlan).toBeGreaterThan(-1);
  expect(iDugme).toBeGreaterThan(iAlan); // düğme alandan SONRA
  expect(iIpucu).toBeGreaterThan(iDugme); // ipucu düğmeden SONRA (eskiden düğme ipucunun da altındaydı)
  const iAdim1 = metinler.indexOf(i18n.t("ayarlar.eslestirmeRehberi.ekranaBakin"));
  expect(iAdim1).toBeLessThan(iAlan);
});
