/**
 * 3B sahnenin ortak durumu: hangi nicelik (|B| / |E|), hangi alan (yedi bobinin Elmer dosyası / hocanın formülü), canlı seans senaryosu.
 *
 * Hocanın sahnesi buraya dört noktadan bağlanır (`tools/patches.ts`): `shown`, `drawn`, `unit` ve bulmacanın beklediği `fieldsSettled`.
 * Elmer dosyası sonradan gelir: geldiğinde sahne yeniden çizilir, dosya yoksa / bozuksa / noktaları tutmuyorsa formül kalır.
 */
import { COIL_MAP, type SceneCoil } from './live';

export type Quantity = 'B' | 'E';
export type Method = 'elmer' | 'formula';
export type Placement = 'frame' | 'coils';
export type Scenario = { placement: Placement; lower: 'ring' | 'spft'; coils: SceneCoil[] };
export type Points = number[][];
/** E şeridinin çözücü modülü (`unit-fields/unit-fields.mjs`). */
export interface UnitFields {
  header: { cage?: boolean; conductivity?: number; points: { surface: number; volume: number } };
  matches(surface: Points, volume: Points): boolean;
  magnitude(request: { placement: Placement; quantity: Quantity; where: 'surface' | 'volume'; frequency: number; coils: SceneCoil[] }): Float64Array;
  fields(placement: Placement, quantity: Quantity, where: 'surface' | 'volume', frequency: number): { re: Float32Array[]; im: Float32Array[] | null };
}

const isTorus = (scenario: Scenario): boolean => scenario.placement === 'coils' && scenario.lower === 'spft';

export function createScene() {
  const pointSets: Points[] = [];
  let checked: boolean | null = null;
  const scene = {
    /** Kullanıcının seçtiği nicelik ve frekans (canlı seansta frekans bobinden gelir). */
    wanted: 'B' as Quantity,
    frequency: 100,
    elmer: null as UnitFields | null,
    live: null as Scenario | null,
    /** Son çizimde gerçekten kullanılanlar. */
    method: 'formula' as Method,
    quantity: 'B' as Quantity,
    torus: false,
    onDrawn: null as (() => void) | null,
    onFields: null as (() => void) | null,
    fieldsSettled: Promise.resolve() as Promise<unknown>,

    /** Sahnenin hesapladığı nokta kümeleri; Elmer dosyasının noktalarıyla karşılaştırmak için. */
    remember(points: Points): void {
      if (pointSets.includes(points)) return;
      pointSets.push(points);
      if (checked === false) checked = null;
    },
    pointsOf(where: 'surface' | 'volume'): Points | undefined {
      return scene.elmer ? pointSets.find((points) => points.length === scene.elmer!.header.points[where]) : undefined;
    },
    /** Dosyanın noktaları sahneninkilerle aynı mı. Sahne noktalarını henüz kurmadıysa bilinmez → formül. */
    elmerFits(): boolean {
      if (!scene.elmer) return false;
      if (checked === null) {
        const surface = scene.pointsOf('surface'), volume = scene.pointsOf('volume');
        if (!surface || !volume) return false;
        checked = scene.elmer.matches(surface, volume);
      }
      return checked;
    },
    setElmer(fields: UnitFields | null): void {
      scene.elmer = fields;
      checked = null;
      scene.onFields?.();
    },
    /** Çizilecek senaryolar. Karşılaştırmanın iki yanı aynı yöntemle hesaplanır, yoksa fark yöntemden gelirdi. */
    shown(current: Scenario, pinned: Scenario | null): Scenario[] {
      const list = scene.live ? [{ ...scene.live, placement: current.placement }] : pinned ? [current, pinned] : [current];
      scene.torus = list.some(isTorus);
      scene.method = !scene.torus && scene.elmerFits() ? 'elmer' : 'formula';
      scene.quantity = scene.method === 'elmer' ? scene.wanted : 'B';
      return list;
    },
    /** İlk çizimde noktalar henüz bilinmez; dosya onlara uyuyorsa sahne bir kez daha, bu kez Elmer alanıyla çizilir. */
    drawn(_list: Scenario[]): void {
      scene.onDrawn?.();
      if (scene.method === 'formula' && !scene.torus && scene.elmerFits()) queueMicrotask(() => scene.onFields?.());
    },
    /** Sahnedeki sıradan cihazın bobin numarası: aynı bobin uygulamanın her ekranında aynı numarayı taşır. */
    coilNumber: (index: number): number => COIL_MAP.find((coil) => coil.studio === index + 1)!.device,
    /** Bobin satırları cihazın numara sırasında; değerler sahnedeki sıralardır. */
    coilOrder: COIL_MAP.map((coil) => coil.studio - 1),
    unit: (): string => (scene.quantity === 'E' ? 'mV/m' : 'mT'),
  };
  return scene;
}

export type Scene = ReturnType<typeof createScene>;
export const scene = createScene();
