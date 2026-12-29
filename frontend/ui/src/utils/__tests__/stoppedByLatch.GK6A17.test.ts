// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-A17 — ACİL DURDUR'dan sonra "durduruldu" ancak KANITLA yazılır: kilit takılı, kart bağlı, veri taze, çalışan bobin yok ve sunucu
 * durduğunu bu kilitten sonra doğruladı. `running:false` tek başına kanıt değildir (sunucu onu teyitten bağımsız yayınlar). Şüphede uyarı kalır.
 */
import { sessionUnverified, stoppedByLatch } from "@/utils/sessionFreshness";

type Live = Parameters<typeof stoppedByLatch>[0];
const coils = (...running: number[]) => [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: running.includes(id) }));
const live = (over: Partial<Live> = {}, snap: object = {}): Live => ({
  wsConnected: true, telemetryStale: false, haveRealData: true,
  snapshot: { stm: "online", coils: coils(), estopMandali: { aktif: true, neden: "manual", zaman: 100 }, estopTeyit: { teyitli: true, kaynak: "estop", zaman: 100.2 }, ...snap } as Live["snapshot"],
  ...over,
});

it("kanıtların hepsi varken durdu; kartın sonradan gelen tüm-sıfır yanıtı da kanıttır", () => {
  expect(stoppedByLatch(live(), false)).toBe(true);
  expect(stoppedByLatch(live({}, { estopTeyit: { teyitli: true, kaynak: "stm_ack", zaman: 103 } }), false)).toBe(true);
});

it.each<[string, Live, boolean]>([
  ["bobin hâlâ çalışıyor görünüyor", live({}, { coils: coils(3) }), false],
  ["kart yanıt vermedi", live({}, { estopTeyit: { teyitli: false, kaynak: "stm_yanitsiz", zaman: 100.3, calisiyordu: true } }), false],
  ["kart yanıt vermedi, sunucu boşta sanıyordu", live({}, { estopTeyit: { teyitli: false, kaynak: "stm_yanitsiz", zaman: 100.3, calisiyordu: false } }), false],
  ["kart bağlı değil", live({}, { stm: "warning" }), false],
  ["kartın durumu bilinmiyor", live({}, { stm: undefined }), false],
  ["sunucuyla bağlantı yok", live({ wsConnected: false }), false],
  ["veri bayat", live({ telemetryStale: true }), false],
  ["teyit henüz gelmedi", live({}, { estopTeyit: null }), false],
  ["teyit önceki basışın", live({}, { estopTeyit: { teyitli: true, zaman: 99 } }), false],
  ["teyidin zamanı yok", live({}, { estopTeyit: { teyitli: true } }), false],
  ["kilidin zamanı yok", live({}, { estopMandali: { aktif: true, neden: "manual" } }), false],
  ["bu ekrandaki basış doğrulanamadı", live(), true],
  ["canlı durum hiç gelmedi", live({ haveRealData: false }), false],
  ["bobin bilgisi yok", live({}, { coils: [] }), false],
  ["bobin alanı yok", live({}, { coils: undefined }), false],
])("KRİTİK: %s → durdu DENMEZ", (_name, input, localUnconfirmed) => {
  expect(stoppedByLatch(input, localUnconfirmed)).toBe(false);
});

it("kilit yokken durdurma sözü yok; kilitliyken seans yine 'sürüyor' sayılmaz (BG96)", () => {
  expect(stoppedByLatch(live({}, { estopMandali: { aktif: false, zaman: 100 } }), false)).toBe(false);
  expect(stoppedByLatch(live({}, { estopMandali: null }), false)).toBe(false);
  expect(sessionUnverified(live().snapshot, true)).toBe(true);
});
