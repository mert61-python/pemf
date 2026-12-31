/**
 * Sahnenin kedileri: standart kedi ve ölçüsü yazılan kediler. Hocanın sahnesi noktalarını buradan ister (`tools/patches.ts`); standart kedide
 * hocanın noktaları olduğu gibi geri döner. Biçim ve yer `own-cat.ts`'te hesaplanır, burada bir kez hesaplanıp saklanır.
 */
import { type Cabinet, findPlace, fitScale, type Measures, type Place, type RangeProblem, rangeProblem, reshape, reshapeNormals, type Scale, type Shape } from './own-cat';
import type { Placement, Points } from './scene';

export type SceneBody = { points: Points; normals: Points; regions: string[] };
export type CatProblem = { kind: 'range'; problem: RangeProblem } | { kind: 'place'; placement: Placement; place: Place };
/** Hesaplanan noktanın hangi kediye ve hocanın hangi noktalarına ait olduğu. */
export type Source = { key: string; base: Points };

/** Saklanan kedi sayısı: iki yan + geri al ile dönülen son ayarlar. */
const KEEP = 4;
const STANDARD: Scale = [1, 1, 1];

type Cat = { key: string; scale: Scale; range: RangeProblem | null; places: Partial<Record<Placement, Place>>; made: Record<Placement, WeakMap<Points, Points>> };

export function createCats() {
  const cats = new Map<string, Cat>(), sources = new WeakMap<Points, Source>();
  let cabinet: Cabinet | null = null, body: SceneBody | null = null;

  /** Standart kedi (ya da standart ölçü yazılmış kedi) için `null`. */
  function find(measures: Measures | undefined): Cat | null {
    if (!measures) return null;
    const fitted = fitScale(measures), range = rangeProblem(measures), scale = fitted?.scale ?? STANDARD;
    if (!range && scale.every((value) => value === 1)) return null;
    const key = range ? 'dışarıda' : scale.map((value) => value.toFixed(5)).join(' ');
    let cat = cats.get(key);
    if (range || !cat) cat = { key, scale, range, places: {}, made: { frame: new WeakMap(), coils: new WeakMap() } };
    // En son kullanılan sonda durur, en eskisi düşer.
    cats.delete(key);
    cats.set(key, cat);
    for (const old of [...cats.keys()].slice(0, -KEEP)) cats.delete(old);
    return cat;
  }
  function placeOf(cat: Cat, placement: Placement): Place {
    if (cat.range || !cabinet || !body) return { shift: 0, touches: null };
    return (cat.places[placement] ??= findPlace(cabinet, placement, reshape(body.points, cat.scale), body.regions));
  }

  return {
    /** Sahne kabini ve gövdeyi kurunca verir; ondan önce ölçülü kedinin yeri bilinmez. */
    know(nextCabinet: Cabinet, nextBody: SceneBody): void {
      [cabinet, body] = [nextCabinet, nextBody];
    },
    /** Çizimlerin ve alan dosyalarının anahtarı; standart kedide boş. */
    key: (measures: Measures | undefined): string => find(measures)?.key ?? '',
    place: (measures: Measures | undefined, placement: Placement): Place => {
      const cat = find(measures);
      return cat ? placeOf(cat, placement) : { shift: 0, touches: null };
    },
    /** Alanı neden gösterilemiyor: ölçü doğrulanan aralıkta değil ya da kedi o yere sığmıyor. */
    problem(measures: Measures | undefined, placement: Placement): CatProblem | null {
      const cat = find(measures);
      if (!cat) return null;
      if (cat.range) return { kind: 'range', problem: cat.range };
      const place = placeOf(cat, placement);
      return place.touches ? { kind: 'place', placement, place } : null;
    },
    /** Sunucunun çözeceği biçim: iki yatış yeri birlikte. */
    shape(measures: Measures | undefined): Shape | null {
      const cat = find(measures);
      return cat && !cat.range ? { scale: cat.scale, shift: [placeOf(cat, 'frame').shift, placeOf(cat, 'coils').shift] } : null;
    },
    points(measures: Measures | undefined, placement: Placement, base: Points): Points {
      const cat = find(measures);
      if (!cat || cat.range) return base;
      let made = cat.made[placement].get(base);
      if (!made) {
        made = reshape(base, cat.scale, placeOf(cat, placement).shift);
        cat.made[placement].set(base, made);
        sources.set(made, { key: cat.key, base });
      }
      return made;
    },
    /** Ölçekli çizim: yalnız biçim, kabindeki yer yok. */
    outline(measures: Measures | undefined, points: Points): Points {
      const cat = find(measures);
      return cat && !cat.range ? reshape(points, cat.scale) : points;
    },
    normals(measures: Measures | undefined, points: Points, normals: Points): Points {
      const cat = find(measures);
      return cat && !cat.range ? reshapeNormals(points, normals, cat.scale) : normals;
    },
    source: (points: Points): Source => sources.get(points) ?? { key: '', base: points },
  };
}
export type Cats = ReturnType<typeof createCats>;
