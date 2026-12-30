// Author: mertaygn, cglrgrkn
/**
 * Görüntüdeki numaralar ile yanındaki listenin eşlemesi (sunucunun `image_findings` alanı, `cv_common/image_findings.py`).
 *
 * Az bulguda her bulgunun kendi numarası vardır ("1 2 Eritrosit … 2"). Yüzlerce hücrede tek tek numara görüntüyü örter: o zaman her TÜR bir
 * numara alır ve görüntüdeki her hücre türünün numarasını taşır. İki durumda da görüntüdeki numara listedekiyle aynıdır.
 */
export interface ImageFinding {
  no: number;
  class_key: string;
  confidence: number | null;
  /** x1, y1, x2, y2 — `image_w` × `image_h` pikselinde. Yalnız yeri bilinen bulguda null. */
  box: number[] | null;
  center: number[];
}

export interface ImageFindings {
  /** null = kök görüntü zaten yazısız. */
  image_base64: string | null;
  image_w: number;
  image_h: number;
  items: ImageFinding[];
}

export interface FindingMark { id: number; label: string; box: number[] | null; center: number[]; /** Bulgu değil, yalnız adı (sağlıklı kuyu): koyu zeminde yazar. */ quiet?: boolean }
export interface FindingGroup { classKey: string; labels: string[]; count: number; confidence: number | null }

/** Bundan çok bulguda tek tek numara verilmez. */
export const INDIVIDUAL_LIMIT = 12;

/** Eski sunucu alanı göndermez, biçimi bozuk alan da yok sayılır → çağıran eski görüntüyü çizer. */
export function readFindings(raw: unknown): ImageFindings | null {
  const f = raw as ImageFindings | null | undefined;
  return f && Array.isArray(f.items) && f.image_w > 0 && f.image_h > 0 ? f : null;
}

/** Listede her bulgunun kendi satırı varsa (tümör, organ, CT): sayısı ne olursa olsun tek tek numara. `prefix`: "T" → "T1". */
export function individualMarks(items: ImageFinding[], prefix = ""): FindingMark[] {
  return items.map(({ no, box, center }, i) => ({ id: no, label: `${prefix}${i + 1}`, box, center }));
}

/** `order`: türlerin listedeki sırası; verilmeyen tür görüldüğü sırada sona eklenir. */
export function groupFindings(items: ImageFinding[], order: readonly string[] = []): { marks: FindingMark[]; groups: FindingGroup[] } {
  const keys = [...new Set([...order.filter((k) => items.some((i) => i.class_key === k)), ...items.map((i) => i.class_key)])];
  const individual = items.length <= INDIVIDUAL_LIMIT;
  let next = 1;
  const numbered = keys.flatMap((k) => items.filter((i) => i.class_key === k)).map((item) => ({ item, label: String(individual ? next++ : keys.indexOf(item.class_key) + 1) }));
  return {
    marks: numbered.map(({ item, label }) => ({ id: item.no, label, box: item.box, center: item.center })),
    groups: keys.map((classKey) => {
      const own = numbered.filter(({ item }) => item.class_key === classKey);
      return { classKey, labels: [...new Set(own.map((n) => n.label))], count: own.length, confidence: own[0].item.confidence };
    }),
  };
}

export interface PlacedMark extends FindingMark {
  /** Çizilen çerçeve (kutu ölçüsünde). */
  frame: { left: number; top: number; width: number; height: number } | null;
  badge: { left: number; top: number };
}

function grown(f: { left: number; top: number; width: number; height: number }) {
  const [dx, dy] = [Math.max(MIN_FRAME - f.width, 0), Math.max(MIN_FRAME - f.height, 0)];
  return { left: f.left - dx / 2, top: f.top - dy / 2, width: f.width + dx, height: f.height + dy };
}

/** Bundan küçük bulgunun (böbrek taşı) çerçevesi bu boya büyür: görüntüde seçilebilsin. */
const MIN_FRAME = 14;

/** Görüntünün `area` (x1, y1, x2, y2) çevresi: görüntüyle aynı oranda, onun içinde kalan bölge. En çok on kat yakınlaşır. */
export function closeUpRegion([x1, y1, x2, y2]: number[], image: { w: number; h: number }): { x: number; y: number; w: number; h: number } {
  const share = Math.min(Math.max((x2 - x1) / image.w, (y2 - y1) / image.h, 0.1), 1);
  const [w, h] = [image.w * share, image.h * share];
  const start = (middle: number, size: number, max: number) => Math.min(Math.max(middle - size / 2, 0), max - size);
  return { x: start((x1 + x2) / 2, w, image.w), y: start((y1 + y2) / 2, h, image.h), w, h };
}

/**
 * Bulguları gösterilen kutunun ölçüsüne taşır; rozet çerçevenin köşesine (küçük çerçevede örtmesin diye dışına), önceki rozetlere binmeyecek ilk
 * yere konur ve görüntüden taşmaz. `quiet` işaret bir yerin adıdır: kaydırılırsa başka yeri gösterir → yalnız kendi yerine yazılır (yuvarlak rozetler kenarından
 * biraz değebilir), sığmazsa yazılmaz.
 */
export function placeMarks(marks: FindingMark[], image: { w: number; h: number }, shown: { width: number; height: number }, badge: number): PlacedMark[] {
  const kx = shown.width / image.w;
  const ky = shown.height / image.h;
  const used: { left: number; top: number }[] = [];
  const inside = (v: number, max: number) => Math.min(Math.max(v, 0), Math.max(max - badge, 0));
  return marks.flatMap((mark) => {
    const [cx, cy] = [mark.center[0] * kx, mark.center[1] * ky];
    const frame = mark.box
      ? grown({ left: mark.box[0] * kx, top: mark.box[1] * ky, width: (mark.box[2] - mark.box[0]) * kx, height: (mark.box[3] - mark.box[1]) * ky })
      : null;
    const half = badge / 2;
    const out = frame && Math.min(frame.width, frame.height) < badge ? half : 0;
    const corners: [number, number][] = frame
      ? [[frame.left + frame.width + out, frame.top - out], [frame.left - out, frame.top - out], [frame.left + frame.width + out, frame.top + frame.height + out], [frame.left - out, frame.top + frame.height + out]]
      : mark.quiet ? [[cx, cy]] : [[cx, cy], [cx + badge, cy], [cx - badge, cy], [cx, cy + badge], [cx, cy - badge]];
    const spots = corners.map(([x, y]) => ({ left: inside(x - half, shown.width), top: inside(y - half, shown.height) }));
    const apart = badge * (mark.quiet ? 0.7 : 1);
    const free = spots.find((p) => used.every((u) => Math.abs(u.left - p.left) >= apart || Math.abs(u.top - p.top) >= apart)) ?? (mark.quiet ? null : spots[0]);
    if (!free) return [];
    used.push(free);
    return [{ ...mark, frame, badge: free }];
  });
}
