// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #6 — kart kablosu bir kez çekilince zilde üç satır ve "3" çıkıyordu: hepsi sunucunun aynı `olay`ı. Aynı olayın iletileri tek satırdır, hiçbir
 * cümle kaybolmaz; ayrı olay (ikinci çekiliş, başka ACİL DURDUR) kendi satırında kalır.
 */
import type { AppNotification } from "@/types/domain";
import { groupNotifications, unreadGroups } from "@/utils/notificationGroups";

const at = (second: number) => new Date(Date.UTC(2026, 11, 30, 10, 0, second)).toISOString().replace("Z", "");
const row = (id: number, message: string, second: number, over: Partial<AppNotification> = {}): AppNotification =>
  ({ id, message, mesajlar: { tr: message, en: `EN ${message}` }, level: "error", timestamp: at(second), olay: "stm_disconnected", ...over });
const texts = (list: AppNotification[]) => list.map((n) => n.message);

it("KRİTİK SIRA: bir kablo çekilişinin iletileri tek tek gelir, satır ve okunmamış sayısı hep 1 kalır; metinler alt alta, en yeni üstte", () => {
  const arrived = [row(1, "⚠️ Kart koptu, kilit kuruldu.", 0), row(2, "Seans durduruldu.", 1), row(3, "⚠️ Durduğu doğrulanamadı.", 9)];
  let list: AppNotification[] = [];
  for (const n of arrived) {
    list = [n, ...list];
    expect([groupNotifications(list).length, unreadGroups(list)]).toEqual([1, 1]);
  }
  const [group] = groupNotifications(list);
  expect(group).toMatchObject({ id: 3, timestamp: at(9), level: "error" });
  expect(group.message).toBe("Durduğu doğrulanamadı.\nSeans durduruldu.\nKart koptu, kilit kuruldu.");
  expect(group.mesajlar?.en).toBe("EN ⚠️ Durduğu doğrulanamadı.\nEN Seans durduruldu.\nEN ⚠️ Kart koptu, kilit kuruldu.");
});

it("KRİTİK: kablo kısa sürede ikinci kez çekilince ikinci satır açılır (olay gizlenmez)", () => {
  const list = [row(4, "Seans durduruldu.", 21), row(3, "Kart koptu.", 20), row(2, "Seans durduruldu.", 1), row(1, "Kart koptu.", 0)];
  expect(groupNotifications(list).map((n) => n.id)).toEqual([4, 2]);
  expect(texts(groupNotifications(list))).toEqual(["Seans durduruldu.\nKart koptu.", "Seans durduruldu.\nKart koptu."]);
});

it("olaysız ileti, başka olay ve 60 saniyeden eski ileti birleşmez; sıra değişmez", () => {
  const list = [row(5, "A", 90), row(4, "B", 80, { olay: undefined }), row(3, "C", 70, { olay: "stm_watchdog_timeout" }), row(2, "D", 60), row(1, "E", 29)];
  expect(groupNotifications(list).map((n) => [n.id, n.message])).toEqual([[5, "A\nD"], [4, "B"], [3, "C"], [1, "E"]]);
  const only = row(1, "tek", 0);
  expect(groupNotifications([only])[0]).toBe(only);
});

it("zamanı okunamayan ileti birleşmez, kaybolmaz", () => {
  expect(groupNotifications([row(2, "A", 1), row(1, "B", 0, { timestamp: "?" })])).toHaveLength(2);
});

it("eski sunucu (tek dilli) satırıyla birleşince eksik dil Türkçeden tamamlanır", () => {
  const [group] = groupNotifications([row(2, "A", 1), row(1, "B", 0, { mesajlar: undefined })]);
  expect([group.message, group.mesajlar]).toEqual(["A\nB", { tr: "A\nB", en: "EN A\nB" }]);
});

it("KRİTİK: grup, içindeki her ileti okununca okunmuş; hepsi çözülünce çözülmüş sayılır; düzey açık kalanların en ağırıdır", () => {
  const [a, b] = [row(2, "A", 1, { level: "warning" }), row(1, "B", 0)];
  const one = (list: AppNotification[]) => { const [g] = groupNotifications(list); return [g.level, g.read === true, g.cozuldu === true]; };
  expect(one([a, b])).toEqual(["error", false, false]);
  expect(one([a, { ...b, read: true }])).toEqual(["error", false, false]);
  expect(one([a, { ...b, read: true, cozuldu: true }])).toEqual(["warning", false, false]);
  expect(one([{ ...a, read: true, cozuldu: true }, { ...b, read: true, cozuldu: true }])).toEqual(["error", true, true]);
  expect(unreadGroups([{ ...a, read: true }, { ...b, read: true }])).toBe(0);
  const info = row(1, "C", 0, { level: "info" });
  expect(one([{ ...info, id: 2, message: "D" }, info])).toEqual(["info", false, false]);
});

it("tanınmayan düzey (yeni sunucu) grubu düşürmez: en yeni iletinin düzeyi yazılır", () => {
  const unknown = { level: "kritik" as never };
  expect(groupNotifications([row(2, "A", 1, unknown), row(1, "B", 0, unknown)]).map((n) => n.level)).toEqual(["kritik"]);
});

it("boş liste", () => {
  expect([groupNotifications([]), unreadGroups(undefined)]).toEqual([[], 0]);
});
