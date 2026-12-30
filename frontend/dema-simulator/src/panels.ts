/** Hocanın betiklerinden SONRA koşar: zorunlu cümle, alan kaynağı, canlı seans, Elmer bölümü, dosya kaydetme, telefon düzeni. */
import { build } from './dom';
import { installDownloads, installLinks } from './downloads';
import { installElmerPanel } from './elmer-panel';
import { installFieldPanel } from './field-panel';
import { channel, embedded, storage } from './host';
import { DIL, t } from './i18n';
import { reversedCoils } from './live';
import { installLivePanel } from './live-panel';
import { installPhone, installTilt } from './phone';
import { scene } from './scene';

scene.onDrawn = installFieldPanel(scene);
if (embedded) installLivePanel(scene, channel);
scene.onFields = renderCat;

document.querySelector('.topbar')?.after(build('p', { id: 'studio-notice', textContent: t('notice') }));
document.body.append(build('footer', { id: 'studio-credit' }, t('credit'), ' · ', build('a', { href: 'LICENSE', textContent: t('license') })));
el('coil-equal').before(build('p', { id: 'coil-note', className: 'muted', textContent: t('coils.note', { coils: reversedCoils(DIL) }) }));
el('puzzle-canvas').parentElement?.nextElementSibling?.after(build('p', { id: 'puzzle-source', className: 'muted' }));
void scene.fieldsSettled.then(() => {
  el('puzzle-source').textContent = scene.elmer ? t('source.puzzleElmer') : t('source.puzzleFormula');
});

installTilt();
if (embedded) {
  installElmerPanel();
  installDownloads(channel, (text) => notice(text, true));
  installLinks(channel);
  channel.request<Record<string, unknown>>({ tur: 'pemf.studio.depo', is: 'oku' }).then((saved) => {
    if (!storage.restore(saved ?? {}).includes('pemf-recent-v2')) return;
    try {
      recent = (JSON.parse(storage.getItem('pemf-recent-v2') as string) as { data: unknown }[]).filter((item) => validProject(item.data));
    } catch {
      return;
    }
    listRecent();
  }, () => {});
}
if (channel.native) installPhone(channel);
