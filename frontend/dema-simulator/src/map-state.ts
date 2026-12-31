/** «Kedimin ölçüsü» sayfasının üçüncü adımı: harita hazır mı. Hocanın kodu sonucu gösterince ya da ölçü değişip geçersiz kalınca güncellenir. */
import { t } from './i18n';

export function installMapState(): void {
  const result = el('cat-field-result'), open = el('nav-results'), text = el('map-state');
  open.textContent = t('measure.openMap');
  const show = (): void => {
    open.hidden = result.hidden;
    text.textContent = result.hidden ? t('measure.mapWaiting') : t('measure.mapReady');
  };
  new MutationObserver(show).observe(result, { attributeFilter: ['hidden'] });
  show();
}
