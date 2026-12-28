// Author: mertaygn, cglrgrkn
/**
 * R4-B.2 (istem 120 R4 bağımsız inceleme, 2.4.2 gerilemesi — yayından önce düzeltildi, Y545): TE-14 (b) kart durumunu 5 sn'de bir
 * yokluyor; `durumUygula` BOŞ kutuyu kayıtlı değerle yeniden dolduruyordu → kullanıcı değiştirmek için sildiği fantom / örnek tabanı
 * değerini geri buluyor ("1.5" + "2" → "1.52"), isteğe bağlı boy / en silinmiş hâliyle hiç gönderilemiyordu.
 * SÖZLEŞME: yoklama kutuya yalnız sunucudan İLK KEZ gelen değeri yazar (GEÇ GELEN VERİ: ilk durum ya da tek tek alanlar sonradan gelebilir);
 * bir kez dolmuş kutuya dokunmaz. Kullanıcı eylemi boş kutuyu doldurur; Kaydet / Uygula sonrası kutu SUNUCUDA KAYITLI değeri
 * gösterir. Durum METNİ (TE-14 b) her yoklamada yenilenir. Düzen `KabinKalibrasyonuKarti.TE14b…` ile aynı; sahte yalnız ağ sınırında.
 */
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { act, fireEvent, render, type RenderResult } from "@testing-library/react-native";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();

import { ISARET_DURUM_YOKLAMA_MS, KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

/** UX-094 / UX-095 (G5b-3b): kabin HAZIRKEN "İşaretleri denetle" / "Doğrula" günlük kartta değil "Kabin servisi"nde — günlükte yoksa servisi açar. */
const servisteBul = (e: { queryByTestId: (id: string) => unknown; getByTestId: (id: string) => any }, id: string) => {
  if (!e.queryByTestId(id)) fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  return e.getByTestId(id);
};
import { TR } from "@/i18n/__tests__/kaynakMetni";

const doldur = (m: string, p: Record<string, string | number>) => Object.entries(p).reduce((s, [k, v]) => s.split(`{{${k}}}`).join(String(v)), m);
const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 9, toplam: 9, rmsPx: 5.4, zaman: "2026-12-15T16:28:11", sonOynama: null };
const TEMEL = { var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-15T15:00:00+0300", isaret: ISARET };
const DURUM = {
  ...TEMEL,
  olculenLensTabanCm: 38.8,
  olculenLensCm: { sol: 26, on: 11.5, taban: 38.8 },
  tabanYukseltmesiCm: 0,
  fantom: { kalinlikCm: 3, tumorDerinligiCm: 1.5, boyCm: [9.9, 8.6] },
};

beforeEach(() => {
  jest.useFakeTimers();
  mockGet.mockReset().mockResolvedValue(DURUM);
  mockPost.mockReset().mockResolvedValue({ durum: DURUM });
});
afterEach(() => jest.useRealTimers());

async function yoklama(n = 1) {
  for (let i = 0; i < n; i++) {
    const once = mockGet.mock.calls.length;
    await act(async () => {
      jest.advanceTimersByTime(ISARET_DURUM_YOKLAMA_MS);
      await Promise.resolve();
    });
    await act(async () => {});
    expect(mockGet.mock.calls.length).toBe(once + 1); // ön-doğrulama: yoklama gerçekten koştu
  }
}
async function bas(e: RenderResult, id: string) {
  { const d = servisteBul(e, `kabin-kalibrasyonu-${id}`); await act(async () => { fireEvent.press(d); }); } // servis act DIŞINDA açılır
  await act(async () => {});
}
async function yaz(e: RenderResult, id: string, metin: string) {
  await act(async () => { fireEvent.changeText(e.getByTestId(`kabin-kalibrasyonu-${id}`), metin); });
}
const kutu = (e: RenderResult, id: string) => e.getByTestId(`kabin-kalibrasyonu-${id}`).props.value as string;
const ALANLAR = ["fantom-kalinlik", "fantom-derinlik", "fantom-boy", "fantom-en", "taban-uzaklik"];
const kutular = (e: RenderResult) => ALANLAR.map((a) => kutu(e, a));

async function numuneAcik() {
  const e = render(<KabinKalibrasyonuKarti model="fantom" />);
  await act(async () => {});
  await bas(e, "numune-ac");
  return e;
}

it("KRİTİK R4-B.2: kullanıcının SİLDİĞİ fantom / örnek tabanı değeri yoklamalarla GERİ GELMEZ; dolu kutular aynen", async () => {
  const e = await numuneAcik();
  expect(kutular(e)).toEqual(["3", "1,5", "9,9", "8,6", "38,8"]);
  await yaz(e, "fantom-derinlik", "");
  await yaz(e, "taban-uzaklik", "");
  await yoklama(3);
  expect(kutular(e)).toEqual(["3", "", "9,9", "8,6", ""]);
  await yaz(e, "fantom-derinlik", "2"); // "1.5" + "2" → "1.52" OLMAZ
  await yoklama();
  expect(kutu(e, "fantom-derinlik")).toBe("2");
});

it("KRİTİK R4-B.2: elle kalibrasyonun lens kutuları da yoklamayla geri dolmaz (üçü birden silinince)", async () => {
  mockPost.mockImplementation(async (yol: string) =>
    yol === "/ai/pro/kalibrasyon/kare"
      ? { kareKimligi: "k1", genislik: 1920, yukseklik: 1080, image_base64: "QUJD", plaka: { bulundu: true, kuyuSayisi: 24, kareSayisi: 3, metin: null } }
      : null,
  );
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  for (const id of ["gelismis-ac", "elle-ac", "baslat"]) await bas(e, id);
  for (const i of [0, 2]) {
    await yaz(e, `sol-${i}`, "10");
    await yaz(e, `on-${i}`, "20");
  }
  await bas(e, "konum-ekle");
  expect(["sol", "on", "taban"].map((a) => kutu(e, `lens-${a}`))).toEqual(["26,0", "11,5", "38,8"]);
  for (const a of ["sol", "on", "taban"]) await yaz(e, `lens-${a}`, "");
  await yoklama(2);
  expect(["sol", "on", "taban"].map((a) => kutu(e, `lens-${a}`))).toEqual(["", "", ""]);
});

it("KRİTİK R4-B.2: silinen boy / en 5 sn sonra Kaydet'te null gider (eski ölçü DEĞİL); Kaydet sonrası kutular SUNUCUDA KAYITLI değeri gösterir", async () => {
  const e = await numuneAcik();
  await yaz(e, "fantom-derinlik", "");
  await yaz(e, "fantom-boy", "");
  await yaz(e, "fantom-en", "");
  await yoklama();
  // sunucu: iki kutu da boş + AÇIK olcuSil → ölçü YOK (R4b-2 / INC-B-3: kayıtlı ölçü silinir); derinlik boş → 0 (kalibrasyon_fantom)
  mockPost.mockResolvedValue({ durum: { ...DURUM, fantom: { kalinlikCm: 3, tumorDerinligiCm: 0, boyCm: null } } });
  await bas(e, "fantom-kaydet");
  expect(mockPost.mock.calls.find((c) => c[0] === "/ai/pro/kalibrasyon/fantom")?.[1]).toEqual({
    kalinlikCm: 3,
    tumorDerinligiCm: 0,
    boyCm: null,
    enCm: null,
    olcuSil: true,
  });
  expect(kutular(e)).toEqual(["3", "0", "", "", "38,8"]);
});

it("KRİTİK INC-B-3: boy / en'e SAYI OLMAYAN metin yazılınca null gider ama olcuSil GİTMEZ (sunucu kayıtlı ölçüyü korur); dolu çiftte de yok", async () => {
  const e = await numuneAcik();
  await yaz(e, "fantom-boy", "9.9cm");
  await yaz(e, "fantom-en", "x");
  mockPost.mockResolvedValue({ durum: DURUM });
  await bas(e, "fantom-kaydet");
  const govde = mockPost.mock.calls.find((c) => c[0] === "/ai/pro/kalibrasyon/fantom")?.[1];
  expect(govde).toMatchObject({ boyCm: null, enCm: null });
  expect(govde).not.toHaveProperty("olcuSil");
  for (const [boy, en] of [
    ["9,9", "8,6"],
    ["", "7"],
  ]) {
    mockPost.mockClear();
    await yaz(e, "fantom-boy", boy);
    await yaz(e, "fantom-en", en);
    laterPress();
    await bas(e, "fantom-kaydet");
    expect(mockPost.mock.calls.find((c) => c[0] === "/ai/pro/kalibrasyon/fantom")?.[1]).not.toHaveProperty("olcuSil");
  }
});

it("KRİTİK R4b-2: boy silinip yalnız en yazılınca YARIM çift olduğu gibi gider → sunucu 422 ('boy ve en birlikte'), kayıtlı ölçü SİLİNMEZ, kutular kalır", async () => {
  const e = await numuneAcik();
  await yaz(e, "fantom-boy", "");
  await yaz(e, "fantom-en", "7");
  const ileti = "SUNUCU: Fantom değerleri geçersiz — … boy ve en birlikte girilir.";
  mockPost.mockImplementation(async (_y: string, _g: unknown, _z: unknown, op: { onHttpError?: (...a: unknown[]) => void }) => {
    op.onHttpError?.(422, ileti, { detail: ileti });
    return null;
  });
  await bas(e, "fantom-kaydet");
  // eskiden iki alan da null gidiyordu → R4b-2 sunucusunda kayıtlı ölçü sessizce silinirdi
  expect(mockPost.mock.calls.find((c) => c[0] === "/ai/pro/kalibrasyon/fantom")?.[1]).toMatchObject({ boyCm: null, enCm: 7 });
  expect(kutular(e)).toEqual(["3", "1,5", "", "7", "38,8"]);
  expect(e.getByText(ileti)).toBeTruthy();
});

it("R4-B.2: Uygula (örnek tabanı) sonrası kutu sunucudaki değerden; o sırada yazılmış fantom değeri EZİLMEZ", async () => {
  const e = await numuneAcik();
  await yaz(e, "fantom-kalinlik", "4");
  await yaz(e, "taban-uzaklik", "36,84");
  mockPost.mockResolvedValue({ durum: { ...DURUM, tabanYukseltmesiCm: 2 } });
  await bas(e, "taban-uygula");
  expect(mockPost.mock.calls.find((c) => c[0] === "/ai/pro/kalibrasyon/taban")?.[1]).toEqual({ lensUzaklikCm: 36.84 });
  expect(kutu(e, "taban-uzaklik")).toBe("36,8");
  expect(kutu(e, "fantom-kalinlik")).toBe("4");
});

it("R4-B.2 eski sunucu: Kaydet / Uygula yanıtında fantom / lens yüksekliği yoksa kullanıcının yazdığı KALIR", async () => {
  const e = await numuneAcik();
  await yaz(e, "fantom-kalinlik", "4");
  mockPost.mockResolvedValue({ durum: { ...DURUM, fantom: undefined } });
  await bas(e, "fantom-kaydet");
  expect(kutu(e, "fantom-kalinlik")).toBe("4");
  await yaz(e, "taban-uzaklik", "36");
  mockPost.mockResolvedValue({ durum: { ...DURUM, olculenLensTabanCm: null } });
  await bas(e, "taban-uygula");
  mockGet.mockResolvedValue({ ...DURUM, olculenLensTabanCm: 38.8 });
  await yoklama(); // lens yüksekliği gelince kutu yeniden çizilir
  expect(kutu(e, "taban-uzaklik")).toBe("36");
});

it("KRİTİK GEÇ GELEN VERİ: ilk okuma boş dönerse (backend henüz açılmadı) sonraki yoklama kutuları DOLDURUR; sonra silinen yine geri gelmez", async () => {
  mockGet.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValue(DURUM);
  const e = render(<KabinKalibrasyonuKarti model="fantom" />);
  await act(async () => {});
  expect(e.queryByTestId("kabin-kalibrasyonu-numune-ac")).toBeNull(); // durum yok
  await yoklama(2);
  await bas(e, "numune-ac");
  expect(kutular(e)).toEqual(["3", "1,5", "9,9", "8,6", "38,8"]);
  await yaz(e, "fantom-boy", "");
  await yoklama();
  expect(kutu(e, "fantom-boy")).toBe("");
});

it("KRİTİK GEÇ GELEN VERİ (alan alan): kart açıkken SONRADAN girilen fantom ayarı / lens yüksekliği ilk geldiği yoklamada kutuya yazılır", async () => {
  mockGet.mockResolvedValue({ ...TEMEL, fantom: { kalinlikCm: 3, tumorDerinligiCm: null, boyCm: null } });
  const e = await numuneAcik();
  expect(e.getByText(TR["ai.kalibrasyon.taban.lensYok"])).toBeTruthy();
  expect(kutu(e, "fantom-kalinlik")).toBe("3");
  await yaz(e, "fantom-kalinlik", "");
  mockGet.mockResolvedValue(DURUM); // başka yerden kaydedildi (telefon / içe aktarma)
  await yoklama();
  expect(kutular(e)).toEqual(["", "1,5", "9,9", "8,6", "38,8"]); // ilk kez gelenler dolar, silinen kalınlık geri gelmez
});

it("KRİTİK GEÇ GELEN VERİ (ters sıra): açılış okuması yoklamadan SONRA dönerse o arada silinen değer geri gelmez", async () => {
  let acilis: (d: unknown) => void = () => {};
  mockGet.mockImplementationOnce(() => new Promise((c) => { acilis = c; }));
  const e = render(<KabinKalibrasyonuKarti model="fantom" />);
  await yoklama();
  await bas(e, "numune-ac");
  expect(kutu(e, "fantom-derinlik")).toBe("1,5");
  await yaz(e, "fantom-derinlik", "");
  await act(async () => { acilis(DURUM); });
  expect(kutu(e, "fantom-derinlik")).toBe("");
});

it("R4-B.2: kullanıcı eylemi (İşaretleri denetle) boş kutuyu sunucudaki değerle doldurur — yoklama değil, istek", async () => {
  const e = await numuneAcik();
  await yaz(e, "fantom-derinlik", "");
  await yoklama();
  expect(kutu(e, "fantom-derinlik")).toBe("");
  mockPost.mockResolvedValue({ isaret: { gecerli: true, yazildi: true, eylem: null }, image_base64: null, kareBoyutu: null, durum: DURUM });
  await bas(e, "isaret-denetle");
  expect(kutu(e, "fantom-derinlik")).toBe("1,5");
});

it("R4-B.2 ↔ TE-14 (b): kutu silinmişken yoklama durum METNİNİ ve özeti yine yeniler", async () => {
  const e = await numuneAcik();
  await yaz(e, "taban-uzaklik", "");
  mockGet.mockResolvedValue({ ...DURUM, tabanYukseltmesiCm: 2, isaret: { ...ISARET, gorunen: 7, zaman: "2026-12-15T16:30:00" } });
  await yoklama();
  expect(e.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children).toBe(doldur(TR["ai.kalibrasyon.isaret.durumHazir"], { n: 7, toplam: 9 }));
  expect(e.getByTestId("kabin-kalibrasyonu-taban-durum").props.children).toBe(doldur(TR["ai.kalibrasyon.taban.durum"], { cm: "2,0" }));
  expect(kutu(e, "taban-uzaklik")).toBe("");
});

it("R4-B.2: kart kapanıp açılınca silinip kaydedilmemiş kutular yine sunucudan dolar", async () => {
  const e = await numuneAcik();
  await yaz(e, "fantom-boy", "");
  await yaz(e, "taban-uzaklik", "");
  await yoklama();
  e.unmount();
  expect(kutular(await numuneAcik())).toEqual(["3", "1,5", "9,9", "8,6", "38,8"]);
});
