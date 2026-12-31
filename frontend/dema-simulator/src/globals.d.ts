/** Hocanın klasik betiklerinin genel adları (`tools/patches.ts` → `EXPECTED` bunların kaynakta durduğunu derlemede denetler). */
import type { SceneCoil } from './live';
import type { Scenario, Scene } from './scene';

declare global {
  const __UNIT_FIELDS__: boolean;
  function el<T extends HTMLElement = HTMLInputElement>(id: string): T;
  function api(url: string, options?: { body?: string }): Promise<unknown>;
  function download(name: string, content: string | Blob, type: string): void;
  function notice(text: string, error?: boolean): void;
  function renderCat(): void;
  function listRecent(): void;
  function validProject(data: unknown): boolean;
  function activateProject(...details: unknown[]): void;
  function setPage(page: string): void;
  function openResults(): void;
  let catView: string;
  let currentPage: string;
  let activeWorkspace: 'cat' | 'coil';
  let projectName: string;
  let catFieldBusy: boolean;
  let recent: unknown[];
  interface Window {
    api: typeof api;
    download: typeof download;
    activateProject: typeof activateProject;
    setPage: typeof setPage;
    catScene?: {
      render(): void;
      look(angle: { yaw?: number; pitch?: number; zoom?: number }): void;
      works(): boolean;
      prepare: (() => boolean)[];
      load(coils: SceneCoil[] | undefined, compare: Scenario | null, lower?: string): void;
      state(): Scenario;
      compared(): Scenario | null;
    };
  }
  // eslint-disable-next-line no-var
  var studioScene: Scene;
  // eslint-disable-next-line no-var
  var __t: (source: string, ...values: unknown[]) => string;
}
export {};
