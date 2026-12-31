/**
 * 3B sahnenin ortak durumu: hangi nicelik (|B| / |E|), yedi bobinin |E| dosyası, canlı seans senaryosu.
 *
 * Hocanın sahnesi buraya `tools/patches.ts`'teki yamalardan bağlanır. |B| her zaman hocanın formülüyle, |E| dosyayla çizilir. Dosya sonradan
 * gelir: geldiğinde sahne yeniden çizilir; yoksa, bozuksa ya da noktaları tutmuyorsa |E| seçilemez.
 */
import type { Reading, Readings } from './cabin-model';
import { t } from './i18n';
import { COIL_MAP, type SceneCoil } from './live';
import { type Cabinet, type Measures, validMeasures } from './own-cat';
import { type CatProblem, createCats, type SceneBody } from './scene-cats';
import { catName } from './cat-text';
import { createSliceFrame } from './slice-frame';

export type Quantity = 'B' | 'E';
export type Placement = 'frame' | 'coils';
/** `cat`: ölçüsü yazılan kedi (cm, kg); yoksa standart kedi. */
export type Scenario = { placement: Placement; lower: 'ring' | 'spft'; coils: SceneCoil[]; cat?: Measures };
export type Points = number[][];
/** E şeridinin çözücü modülü (`unit-fields/unit-fields.mjs`). */
export interface UnitFields {
  header: { conductivity: number; points: { surface: number; volume: number } };
  matches(surface: Points, volume: Points): boolean;
  magnitude(request: { placement: Placement; quantity: Quantity; where: 'surface' | 'volume'; frequency: number; coils: SceneCoil[] }): Float64Array;
}

const isTorus = (scenario: Scenario): boolean => scenario.placement === 'coils' && scenario.lower === 'spft';

export function createScene() {
  const pointSets: Points[] = [];
  let checked: boolean | null = null;
  const cats = createCats();
  const scene = {
    /** Kullanıcının seçtiği nicelik ve frekans (canlı seansta frekans bobinden gelir). */
    wanted: 'B' as Quantity,
    frequency: 100,
    file: null as UnitFields | null,
    /** Paketteki dosya daha açılmadı: «kurulumda yok» denmez. */
    fileComing: false,
    live: null as Scenario | null,
    /** Seçili kedi: ölçüsü yazılan (`src/cat-panel.ts`) ya da standart. */
    cat: undefined as Measures | undefined,
    cats,
    /** Ölçüsü yazılan kedilerin sunucuda çözülen |E| alanı, `cats.key` ile (`src/own-fields.ts`). */
    ownFiles: new Map<string, UnitFields>(),
    /** Çizilen ayarın alanı neden gösterilemiyor (ölçü aralık dışı, kedi sığmıyor); gösterilebiliyorsa `null`. */
    blocked: null as CatProblem | null,
    /** Son çizimde: |E| seçilebilir miydi, gerçekten ne çizildi. */
    electric: false,
    quantity: 'B' as Quantity,
    torus: false,
    onDrawn: null as (() => void) | null,
    /** Sahne ekranda mı (`src/views.ts`); değilse çizilmez ve hesaplanmaz. */
    visible: (): boolean => true,
    /** Son çizimin tablosu: ekrana yazılan değerlerin kendisi. */
    readings: new Map() as Readings,
    onFields: null as (() => void) | null,
    /** Uygulamanın içinde mi: ölçülü kedinin |E|'si ancak sunucuda çözülür. */
    canSolve: false,
    /** Sahnenin hesapladığı nokta kümeleri (yüzey, hacim). */
    pointSets: pointSets as readonly Points[] as Points[],

    /** Sahnenin hesapladığı nokta kümeleri; dosyanın noktalarıyla karşılaştırmak için. */
    remember(points: Points): void {
      if (!pointSets.includes(points)) pointSets.push(points);
    },
    /** Dosyanın noktaları sahneninkilerle aynı mı. Sahne noktalarını henüz kurmadıysa bilinmez → |E| kapalı. */
    fileFits(): boolean {
      const { file } = scene;
      if (!file) return false;
      if (checked === null) {
        const [surface, volume] = (['surface', 'volume'] as const).map((where) => pointSets.find((points) => points.length === file.header.points[where]));
        if (!surface || !volume) return false;
        checked = file.matches(surface, volume);
      }
      return checked;
    },
    setFile(file: UnitFields | null): void {
      scene.file = file;
      checked = null;
      scene.onFields?.();
    },
    /** Kedinin |E| alanı: standart kedide paketteki dosya, ölçüsü yazılanda sunucunun çözdüğü. */
    fileFor: (key: string): UnitFields | null => (key ? (scene.ownFiles.get(key) ?? null) : scene.fileFits() ? scene.file : null),
    canElectric: (list: Scenario[]): boolean => !list.some(isTorus) && list.every((item) => scene.fileFor(cats.key(item.cat)) !== null),
    /** Çizilecek senaryolar. Karşılaştırmanın iki yanı aynı niceliği gösterir: birinde torus varsa ikisi de |B|. */
    shown(current: Scenario, pinned: Scenario | null, cabinet?: Cabinet, body?: SceneBody): Scenario[] {
      if (cabinet && body) cats.know(cabinet, body);
      const list = scene.live ? [{ ...scene.live, placement: current.placement, cat: current.cat }] : pinned ? [current, pinned] : [current];
      scene.blocked = list.map((item) => cats.problem(item.cat, item.placement)).find(Boolean) ?? null;
      scene.torus = list.some(isTorus);
      scene.electric = !scene.blocked && scene.canElectric(list);
      scene.quantity = scene.electric ? scene.wanted : 'B';
      scene.drawing = list;
      return list;
    },
    /** Son çizilen senaryolar. */
    drawing: [] as Scenario[],
    // Hocanın sahnesinin ölçülü kedi için sorduğu yerler (`tools/patches.ts`).
    catKey: (scenario: { cat?: Measures }): string => cats.key(scenario.cat),
    catPoints: (scenario: { cat?: Measures; placement: Placement }, points: Points): Points => cats.points(scenario.cat, scenario.placement, points),
    catNormals: (scenario: { cat?: Measures }, body: SceneBody): Points => cats.normals(scenario.cat, body.points, body.normals),
    /** Ölçü değiştikçe eski kedilerin alanları bellekte birikmez: standart kedinin ve son iki ölçülü kedinin alanı kalır. */
    trimFields(cache: Record<string, unknown>, key: string): void {
      const own = Object.keys(cache).filter((name) => name.includes('|') && name !== key);
      for (const name of own.slice(0, -5)) delete cache[name];
    },
    /** Ölçekli çizim de seçili kediyi çizer. */
    outline: (points: Points): Points => cats.outline(scene.cat, points),
    validCat: (data: { cat?: unknown; compare?: { cat?: unknown } }): boolean => validMeasures(data.cat) && validMeasures(data.compare?.cat),
    /** İlk çizimde noktalar henüz bilinmez; dosya onlara uyuyorsa sahne bir kez daha, bu kez |E| açık çizilir. */
    drawn(_list: Scenario[]): void {
      scene.readings = new Map();
      scene.onDrawn?.();
      if (!scene.electric && !scene.blocked && scene.canElectric(scene.drawing)) queueMicrotask(() => scene.onFields?.());
    },
    /** Sahnedeki sıradan cihazın bobin numarası: aynı bobin uygulamanın her ekranında aynı numarayı taşır. */
    coilNumber: (index: number): number => COIL_MAP.find((coil) => coil.studio === index + 1)!.device,
    /** Bobin satırları cihazın numara sırasında; değerler sahnedeki sıralardır. */
    coilOrder: COIL_MAP.map((coil) => coil.studio - 1),
    /** |E| tablosunda son sütunlar yüzde 99'luk değerdir (`field-source.ts` `statistics`); başlık bunu söyler. */
    heading(text: string, index: number, row: string[]): string {
      const compared = row.length > 3, first = compared ? 4 : 2;
      if (scene.quantity !== 'E' || index < first) return text;
      return compared ? `${'AB'[index - first]} ${t('quantity.most')}` : t('quantity.most');
    },
    /** Tablo hocanın kodunda dolar; her hücre çifti buradan geçer (önce güncel ayar, sonra saklanan). */
    read(region: string, value: Reading): Reading {
      scene.readings.set(region, [...(scene.readings.get(region) ?? []), value]);
      return value;
    },
    frameSlice: createSliceFrame(),
    /** Karşılaştırmanın bir yanı: hangi ayar, kedi nerede (düğmelerdeki sözle), kaç bobin. Hocanın başlığı yeri «Konum 1 / 2» diye yazar. */
    sideTitle(index: number, placement: Placement, detail: string, cat?: Measures): string {
      const place = placement === 'frame' ? t('cabin.placeFrame') : t('cabin.placeCoils');
      const own = scene.drawing.some((item) => cats.key(item.cat)), who = own ? [catName(cat)] : [];
      return [[index ? t('cabin.sideB') : t('cabin.sideA'), ...who].join(' · '), [place, ...detail.split(' · ').slice(1)].join(' · ')].join('\n');
    },
    unit: (): string => (scene.quantity === 'E' ? 'mV/m' : 'mT'),
  };
  return scene;
}

export type Scene = ReturnType<typeof createScene>;
export const scene = createScene();
