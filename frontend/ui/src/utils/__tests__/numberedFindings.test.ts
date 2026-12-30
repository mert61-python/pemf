// Author: mertaygn, cglrgrkn
/** Görüntüdeki numara = listedeki numara: az bulguda tek tek, çok bulguda tür numarası; rozetler üst üste binmez ve görüntüden taşmaz. */
import { closeUpRegion, groupFindings, INDIVIDUAL_LIMIT, individualMarks, placeMarks, readFindings, type ImageFinding } from "@/utils/numberedFindings";

const item = (no: number, class_key: string, confidence: number | null = 0.9): ImageFinding => ({ no, class_key, confidence, box: [0, 0, 10, 10], center: [5, 5] });

describe("readFindings: eski ya da bozuk yanıtta null (çağıran eski görüntüyü çizer)", () => {
  const good = { image_base64: null, image_w: 640, image_h: 480, items: [] };
  it("geçerli alan aynen döner", () => { expect(readFindings(good)).toBe(good); });
  it.each([undefined, null, {}, { ...good, items: null }, { ...good, image_w: 0 }, { ...good, image_h: 0 }, { ...good, image_w: undefined }])("%j → null", (raw) => {
    expect(readFindings(raw)).toBeNull();
  });
});

it("listede kendi satırı olan bulgular sırasıyla numaralanır; ön ek adın kısaltmasıdır", () => {
  const items = [item(7, "tumor"), item(9, "tumor")];
  expect(individualMarks(items).map((m) => [m.id, m.label])).toEqual([[7, "1"], [9, "2"]]);
  expect(individualMarks(items, "T").map((m) => m.label)).toEqual(["T1", "T2"]);
});

describe("türe göre gruplama", () => {
  it("az bulgu: listedeki sırayla ardışık numara; her türün satırında kendi numaraları, sayısı ve ilk güveni", () => {
    const { marks, groups } = groupFindings([item(1, "b", 0.5), item(2, "a", null), item(3, "b"), item(4, "c")], ["a", "b", "yok"]);
    expect(groups).toEqual([
      { classKey: "a", labels: ["1"], count: 1, confidence: null },
      { classKey: "b", labels: ["2", "3"], count: 2, confidence: 0.5 },
      { classKey: "c", labels: ["4"], count: 1, confidence: 0.9 }, // sırası verilmeyen tür sona
    ]);
    expect(marks.map((m) => [m.id, m.label])).toEqual([[2, "1"], [1, "2"], [3, "3"], [4, "4"]]);
  });
  it("sınırı aşınca her tür tek numara; görüntüdeki her bulgu türünün numarasını taşır", () => {
    const many = Array.from({ length: INDIVIDUAL_LIMIT + 1 }, (_, i) => item(i + 1, i % 2 ? "b" : "a"));
    const { marks, groups } = groupFindings(many);
    expect(groups.map((g) => [g.classKey, g.labels, g.count])).toEqual([["a", ["1"], 7], ["b", ["2"], 6]]);
    expect(new Set(marks.map((m) => m.label))).toEqual(new Set(["1", "2"]));
    expect(marks).toHaveLength(INDIVIDUAL_LIMIT + 1);
    // KARŞIT: tam sınırda hâlâ tek tek
    expect(groupFindings(many.slice(0, INDIVIDUAL_LIMIT)).marks.map((m) => m.label)).toEqual(Array.from({ length: INDIVIDUAL_LIMIT }, (_, i) => String(i + 1)));
  });
  it("bulgu yoksa ikisi de boş", () => { expect(groupFindings([])).toEqual({ marks: [], groups: [] }); });
});

describe("closeUpRegion: görüntünün oranında, onun içinde kalan bölge", () => {
  const photo = { w: 1000, h: 2000 };
  it("geniş yer ortalanır ve sığar; oran korunur", () => { expect(closeUpRegion([400, 900, 600, 1000], photo)).toEqual({ x: 400, y: 750, w: 200, h: 400 }); });
  it("uzun yerde yükseklik belirler", () => { expect(closeUpRegion([450, 600, 550, 1400], photo)).toEqual({ x: 300, y: 600, w: 400, h: 800 }); });
  it("kenarda görüntüden taşmaz", () => {
    expect(closeUpRegion([-50, -50, 150, 50], photo)).toEqual({ x: 0, y: 0, w: 200, h: 400 });
    expect(closeUpRegion([900, 1950, 1100, 2050], photo)).toEqual({ x: 800, y: 1600, w: 200, h: 400 });
  });
  it("görüntüden büyük yer görüntünün tamamıdır; tek nokta en çok on kat yakınlaşır", () => {
    expect(closeUpRegion([-10, 0, 1010, 100], photo)).toEqual({ x: 0, y: 0, w: 1000, h: 2000 });
    expect(closeUpRegion([500, 1000, 500, 1000], photo)).toEqual({ x: 450, y: 900, w: 100, h: 200 });
  });
});

describe("yerleşim", () => {
  const image = { w: 400, h: 200 };
  const shown = { width: 200, height: 100 }; // yarı ölçek
  const mark = (id: number, box: number[] | null, center: number[]) => ({ id, label: String(id), box, center });
  const at = (marks: Parameters<typeof placeMarks>[0], size = shown) => placeMarks(marks, image, size, 20).map((m) => [m.badge.left, m.badge.top]);

  it("çerçeve gösterilen ölçüye taşınır, rozet sağ üst köşesinde", () => {
    const [m] = placeMarks([mark(1, [100, 60, 200, 160], [150, 110])], image, shown, 20);
    expect(m.frame).toEqual({ left: 50, top: 30, width: 50, height: 50 });
    expect(m.badge).toEqual({ left: 90, top: 20 });
  });
  it("aynı yerdeki bulguların rozetleri çerçevenin sıradaki boş köşesine gider", () => {
    const box = [100, 60, 200, 160];
    expect(at([1, 2, 3, 4].map((i) => mark(i, box, [150, 110])))).toEqual([[90, 20], [40, 20], [90, 70], [40, 70]]);
  });
  it("küçük bulgu (böbrek taşı): çerçeve merkezinden büyür, rozet onu örtmeyecek kadar dışarıda durur; boş köşe yine sırayla", () => {
    const tiny = [196, 98, 204, 102]; // gösterilende 4×2
    const [first, second] = placeMarks([mark(1, tiny, [200, 100]), mark(2, tiny, [200, 100])], image, shown, 20);
    expect(first.frame).toEqual({ left: 93, top: 43, width: 14, height: 14 });
    expect(first.badge).toEqual({ left: 107, top: 23 }); // sağ üstte, çerçeveye yalnız köşesinden değer
    expect(second.badge).toEqual({ left: 73, top: 23 });
    // Dar ama uzun: yalnız dar kenarı büyür.
    expect(placeMarks([mark(1, [196, 20, 204, 180], [200, 100])], image, shown, 20)[0].frame).toEqual({ left: 93, top: 10, width: 14, height: 80 });
  });
  it("kutusuz bulgu merkezinde; çakışırsa yanına, sonra altına", () => {
    expect(placeMarks([mark(1, null, [200, 100])], image, shown, 20)[0].frame).toBeNull();
    expect(at([1, 2, 3, 4, 5].map((i) => mark(i, null, [200, 100])))).toEqual([[90, 40], [110, 40], [70, 40], [90, 60], [90, 20]]);
  });
  it("hiç boş yer kalmadıysa ilk yerinde kalır (kaybolmaz)", () => {
    expect(at(Array.from({ length: 6 }, (_, i) => mark(i, null, [200, 100])))[5]).toEqual([90, 40]);
  });
  it("`quiet` ad yalnız kendi yerine yazılır: yanındaki kuyunun üstüne kaymaz, sığmayan yazılmaz (2.4.5 #26)", () => {
    const names = (gap: number) => placeMarks([0, 1, 2, 3].map((i) => ({ ...mark(i, null, [100 + i * gap * 2, 100]), quiet: true })), image, shown, 20).map((m) => [m.id, m.badge.left]);
    expect(names(12)).toEqual([[0, 40], [2, 64]]); // rozet 20 px, kuyular 12 px arayla
    expect(names(14)).toEqual([[0, 40], [1, 54], [2, 68], [3, 82]]); // kenarından değen adlar okunur
  });
  it("kenardaki bulgunun rozeti görüntüden taşmaz; görüntü rozetten küçükse köşede durur", () => {
    expect(at([mark(1, null, [0, 0]), mark(2, null, [400, 200])])).toEqual([[0, 0], [180, 80]]);
    expect(at([mark(1, null, [200, 100])], { width: 10, height: 10 })).toEqual([[0, 0]]);
  });
});
