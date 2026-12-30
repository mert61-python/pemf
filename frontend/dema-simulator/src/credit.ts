/** Sayfanın altı: kaynak satırı ve lisans. Lisans metni sayfanın içindedir: kurulu programda uygulamanın kendi adresi tarayıcıda açılmaz. */
import license from '../upstream/LICENSE?raw';
import { build } from './dom';
import { t } from './i18n';

export const creditFooter = (): HTMLElement =>
  build('footer', { id: 'studio-credit' }, t('credit'), build('details', {}, build('summary', { textContent: t('license') }), build('pre', { lang: 'en', textContent: license })));
