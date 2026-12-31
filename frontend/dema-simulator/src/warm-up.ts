/**
 * Kabin sayfasının ilk çiziminden önce yapılabilecek hesapları (gövde noktaları, yedi bobinin alanı) sayfa boştayken adım adım yapar: başlangıç
 * sayfası donmaz, «Kabinde dene»ye basınca kedi beklemeden gelir. Adım verisi (model dosyaları) daha inmediyse `false` döner, sonra yeniden sorulur.
 */
type Idle = (run: () => void) => unknown;
const RETRY_MS = 300;
const whenIdle: Idle = (run) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(run, { timeout: 3000 }) : setTimeout(run, RETRY_MS));

export function warmUp(steps: (() => boolean)[], idle: Idle = whenIdle, later: Idle = (run) => setTimeout(run, RETRY_MS)): void {
  const [step, ...rest] = steps;
  if (step) idle(() => (step() ? warmUp(rest, idle, later) : later(() => warmUp(steps, idle, later))));
}
