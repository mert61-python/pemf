/** Dosya kaydetme ve dış bağlantılar: yalıtılmış sayfa ikisini de kendisi yapamaz, uygulamadan ister. */
import links from './links.json';
import type { Channel } from './channel';

export async function filePayload(name: string, content: string | Blob, type: string): Promise<{ ad: string; mime: string; kodlama: 'metin' | 'base64'; veri: string }> {
  const mime = type.split(';')[0];
  if (typeof content === 'string') return { ad: name, mime, kodlama: 'metin', veri: content };
  const data = new Uint8Array(await content.arrayBuffer());
  let binary = '';
  for (let at = 0; at < data.length; at += 0x8000) binary += String.fromCharCode(...data.subarray(at, at + 0x8000));
  return { ad: name, mime, kodlama: 'base64', veri: btoa(binary) };
}

export function installDownloads(channel: Channel, problem: (text: string) => void): void {
  window.download = (name, content, type) => {
    filePayload(name, content, type)
      .then((file) => channel.request({ tur: 'pemf.studio.dosya', ...file }))
      .catch((error: Error) => problem(error.message));
  };
}

const byAddress = new Map(Object.entries(links).map(([id, address]) => [address, id]));
export const linkId = (address: string): string | undefined => byAddress.get(address);

export function installLinks(channel: Channel): void {
  document.addEventListener('click', (event) => {
    const link = (event.target as Element).closest?.('a[href]');
    if (!link) return;
    event.preventDefault();
    const id = linkId(link.getAttribute('href') ?? '');
    if (id) channel.send({ tur: 'pemf.studio.baglanti', kimlik: id });
  });
}
