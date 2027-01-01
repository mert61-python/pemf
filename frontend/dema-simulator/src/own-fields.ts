/**
 * Ölçüsü yazılan kedinin |E| alanı: standart dosya ölçeklenmez, sunucu o kedide yeniden çözer (`/api/simulation/own-cat-runs`). Hekim «Elektrik alan»ı
 * seçince kendiliğinden başlar, ölçü değişince süren hesap bırakılıp yenisi başlar; sonuç gelene dek manyetik alan gösterilir.
 */
import { AppError } from './channel';
import type { ElmerRequest, RunStatus } from './elmer';
import { t } from './i18n';
import type { Shape } from './own-cat';
import type { Scene, UnitFields } from './scene';

type Ask = <T>(request: ElmerRequest) => Promise<T>;
export type OwnView = { text: string; percent: number | null };
export type OwnTimes = { settle: number; poll: number };
const KEEP = 2;

export function createOwnFields(scene: Scene, ask: Ask, decode: (base64: string) => Promise<UnitFields>, changed: () => void, times: OwnTimes = { settle: 1000, poll: 700 }) {
  let run: { key: string; id: string; status: RunStatus } | null = null, timer: ReturnType<typeof setTimeout> | undefined;
  const failed = new Map<string, string>();
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  /** Ekrandaki ayarların |E|'si için eksik olan ilk kedi. */
  function missing(): { key: string; shape: Shape } | null {
    if (scene.wanted !== 'E' || scene.blocked || scene.torus) return null;
    for (const { cat } of scene.drawing) {
      const key = scene.cats.key(cat);
      if (key && !scene.ownFiles.has(key)) return { key, shape: scene.cats.shape(cat)! };
    }
    return null;
  }
  function stop(): void {
    clearTimeout(timer);
    if (run?.id) ask({ is: 'hesapIptal', id: run.id }).catch(() => {});
    run = null;
  }
  async function solve(key: string, shape: Shape): Promise<void> {
    const mine = { key, id: '', status: {} as RunStatus };
    run = mine;
    changed();
    try {
      mine.status = await ask<RunStatus>({ is: 'hesaplaKedi', bicim: shape });
      mine.id = String(mine.status.id);
      while (run === mine && (mine.status.durum === 'sirada' || mine.status.durum === 'hesapliyor')) {
        changed();
        await wait(times.poll);
        if (run === mine) mine.status = await ask<RunStatus>({ is: 'hesap', id: mine.id });
      }
      if (run !== mine) {
        // Beklerken vazgeçildi; kimlik o sırada yeni geldiyse sunucudaki hesap da durur.
        ask({ is: 'hesapIptal', id: mine.id }).catch(() => {});
        return;
      }
      if (mine.status.durum !== 'bitti') throw new Error(mine.status.ileti || t('own.failed'));
      const { alan } = await ask<{ alan: string }>({ is: 'sonuc', id: mine.id });
      const file = await decode(alan);
      scene.ownFiles.set(key, file);
      const shown = scene.drawing.map(({ cat }) => scene.cats.key(cat));
      for (const old of [...scene.ownFiles.keys()].filter((name) => !shown.includes(name)).slice(0, -KEEP)) scene.ownFiles.delete(old);
      if (run === mine) run = null;
      scene.onFields?.();
    } catch (error) {
      if (run !== mine) return;
      run = null;
      failed.set(key, error instanceof AppError && error.code === 'yok' ? t('own.missing') : (error as Error).message || t('own.failed'));
    }
    changed();
  }

  return {
    /** Her çizimden sonra: gerekiyorsa hesap başlar, artık gerekmeyen durur. */
    drawn(): void {
      const next = missing();
      clearTimeout(timer);
      if (run && run.key !== next?.key) stop();
      if (!next) return;
      timer = setTimeout(() => {
        // Karar o anda verilir: hesap sürüyor ya da bu arada başarısız olmuş olabilir; nedeni silinip kendiliğinden yeniden başlamaz (KB-3).
        if (missing()?.key === next.key && !run && !failed.has(next.key)) void solve(next.key, next.shape);
      }, times.settle);
    },
    /** «Elektrik alan»a yeniden basıldı: başarısız hesap bir kez daha denenir. */
    retry: (): void => failed.clear(),
    cancel(): void {
      stop();
      scene.wanted = 'B';
      changed();
    },
    view(): OwnView | null {
      const next = missing();
      if (!next) return null;
      const problem = failed.get(next.key);
      if (problem) return { text: problem, percent: null };
      const { durum, onunde, yuzde } = run?.status ?? {};
      if (durum === 'sirada' && onunde) return { text: t('elmer.queued', { count: onunde }), percent: 0 };
      return { text: t('own.running', { percent: yuzde ?? 0 }), percent: yuzde ?? 0 };
    },
  };
}
export type OwnFields = ReturnType<typeof createOwnFields>;
