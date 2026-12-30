// Author: mertaygn, cglrgrkn
/** 2.4.5 #16 — seans kartının hasta / hedef / frekans satırları: canlı durum önce, yoksa ekranın kopyası, o da yoksa satır yok. */
import type { ActiveTreatment } from "@/types/domain";
import { liveSessionPatient, sessionCardValues } from "@/utils/liveSession";

const session = (over: Partial<ActiveTreatment> = {}): ActiveTreatment =>
  ({ isActive: true, mode: "Manuel", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0, ...over });
const mia = { name: "Mia", species: "Kedi", breed: "", owner: "Ayşe" };

it("KRİTİK: hastanın adı seansla aynı iletiden; tür ve sahip yalnız AYNI hayvanın özetinden", () => {
  expect(liveSessionPatient({ activeTreatment: session({ hastaAdi: "Mia" }), patient: mia })).toEqual({ name: "Mia", species: "Kedi", owner: "Ayşe" });
  // Özet önceki hayvanda kaldı (ayrı ileti, geç gelir): onun türü ve sahibi yeni hastaya yazılmaz.
  expect(liveSessionPatient({ activeTreatment: session({ hastaAdi: "Zeytin" }), patient: mia })).toEqual({ name: "Zeytin" });
  expect(liveSessionPatient({ activeTreatment: session({ hastaAdi: "Zeytin" }), patient: null as never })).toEqual({ name: "Zeytin" });
});

it("eski sunucu (alan yok), hasta seçilmedi ve biten seans: hasta özetine düşer, o da yoksa boş", () => {
  expect(liveSessionPatient({ activeTreatment: session(), patient: mia }).name).toBe("Mia");
  expect(liveSessionPatient({ activeTreatment: session({ hastaAdi: null }), patient: null as never })).toEqual({ name: "" });
  expect(liveSessionPatient({ activeTreatment: session({ isActive: false, hastaAdi: "Mia" }), patient: null as never })).toEqual({ name: "" });
  expect(liveSessionPatient({ activeTreatment: undefined as never, patient: mia }).name).toBe("Mia");
});

it("KRİTİK: canlı değer kopyayı ezer; canlı durumda yoksa kopya; ikisinde de yoksa bilinmiyor", () => {
  const copy = session({ frequencyHz: 50, hedef: "Eklem Ağrısı", baslatmaTuru: "bobin" });
  expect(sessionCardValues(session({ frequencyHz: 10, hedef: "Kas Spazmı", baslatmaTuru: "toplu" }), copy)).toEqual({ frequencyHz: 10, hedef: "Kas Spazmı", baslatmaTuru: "toplu" });
  expect(sessionCardValues(session(), copy)).toEqual({ frequencyHz: 50, hedef: "Eklem Ağrısı", baslatmaTuru: "bobin" });
  expect(sessionCardValues(null, copy)).toEqual({ frequencyHz: 50, hedef: "Eklem Ağrısı", baslatmaTuru: "bobin" });
  expect(sessionCardValues(session(), session({ frequencyHz: undefined as never }))).toEqual({ frequencyHz: 0, hedef: null, baslatmaTuru: null });
  expect(sessionCardValues(null, null)).toEqual({ frequencyHz: 0, hedef: null, baslatmaTuru: null });
});
