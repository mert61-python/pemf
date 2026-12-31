/** Tek bobinli hesabın üçüncü adımı: harita hazır mı. Hocanın kodu sonucu gösterince ya da ölçü değişip geçersiz kalınca güncellenir. */
import { t } from './i18n';

export function installMapState(): void {
  const result = el('cat-field-result'), open = el('nav-results'), text = el('map-state');
  open.textContent = t('single.openMap');
  const show = (): void => {
    open.hidden = result.hidden;
    text.textContent = result.hidden ? t('single.mapWaiting') : t('single.mapReady');
  };
  new MutationObserver(show).observe(result, { attributeFilter: ['hidden'] });
  show();
}
