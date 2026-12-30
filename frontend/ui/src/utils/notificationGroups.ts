// Author: mertaygn, cglrgrkn
/**
 * Tek olayın iletileri zilde tek satır (2.4.5 #6): kart kablosu bir kez çekilince "kilit kuruldu", "seans durduruldu", "durduğu doğrulanamadı"
 * ayrı ayrı gelir ve sunucu hepsine aynı `olay`ı yazar. Hiçbir cümle gizlenmez: satırda alt alta dururlar.
 */
import type { AppNotification, NotificationLevel } from "@/types/domain";
import { withoutLeadingSymbol } from "@/utils/leadingSymbol";

/** Sunucunun telefon bildirimindeki süreyle aynı (`CIHAZ_TEKRAR_PENCERESI_S`). */
const WINDOW_MS = 60_000;
const BY_WEIGHT: NotificationLevel[] = ["error", "warning", "info", "success"];

/** En yenisi başta olan liste → satırlar (sıra değişmez). Aynı cümle yeniden geldiyse olay YENİDEN olmuştur: ayrı satır açılır. */
export function groupNotifications(list: AppNotification[] | undefined): AppNotification[] {
  const rows: AppNotification[][] = [];
  const latest = new Map<string, AppNotification[]>();
  for (const n of list ?? []) {
    const group = n.olay ? latest.get(n.olay) : undefined;
    if (group && Date.parse(group[0].timestamp) - Date.parse(n.timestamp) <= WINDOW_MS && !group.some((m) => m.message === n.message)) {
      group.push(n);
      continue;
    }
    const row = [n];
    rows.push(row);
    if (n.olay) latest.set(n.olay, row);
  }
  return rows.map((row) => (row.length > 1 ? merge(row) : row[0]));
}

function merge(row: AppNotification[]): AppNotification {
  const open = row.filter((n) => !n.cozuldu);
  const counted = open.length ? open : row;
  const text = (pick: (n: AppNotification) => string | undefined) => row.map((n) => withoutLeadingSymbol(pick(n) || n.message)).join("\n");
  return {
    ...row[0],
    message: text((n) => n.message),
    mesajlar: { tr: text((n) => n.mesajlar?.tr), en: text((n) => n.mesajlar?.en) },
    level: BY_WEIGHT.find((level) => counted.some((n) => n.level === level)) ?? row[0].level,
    read: row.every((n) => n.read === true),
    cozuldu: open.length === 0,
  };
}

/** Zilin sayısı: içinde okunmamış ileti olan satırlar. */
export const unreadGroups = (list: AppNotification[] | undefined): number => groupNotifications(list).filter((n) => !n.read).length;
