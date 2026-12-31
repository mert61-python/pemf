/**
 * Geri tuşu (Android, telefon tarayıcısı): Studio ana sayfasında değilken tuş önce buraya gelir. Yoksa uygulama Ana Ekran'a döner, sekmeye
 * dönüldüğünde sayfa yeniden yüklenir ve kaydedilmemiş proje kaybolurdu.
 */
import type { Channel } from './channel';

export function installBack(channel: Channel): void {
  const home = el('home-page'), voxels = el('cat-voxels'), dialog = el<HTMLDialogElement>('save-dialog');
  let told = false;
  const tell = (): void => {
    const inner = home.hidden || dialog.open;
    if (inner !== told) channel.send({ tur: 'pemf.studio.konum', ic: (told = inner) });
  };
  const changes = new MutationObserver(tell);
  changes.observe(home, { attributeFilter: ['hidden'] });
  changes.observe(dialog, { attributeFilter: ['open'] });
  channel.on('pemf.studio.geri', () => {
    if (dialog.open) dialog.close();
    else if (!voxels.hidden && !el('cat-page').hidden) el('cat-voxel-toggle').click();
    else el('nav-home').click();
  });
}
