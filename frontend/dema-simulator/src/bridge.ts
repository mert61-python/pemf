/** Hocanın betiklerinden ÖNCE koşar: çeviri, yalıtılmış sayfa uyarlamaları, uygulama kanalı. */
import { DIL, translate } from './i18n';
import { channel, storage } from './host';
import { translatePage } from './page-text';
import { scene } from './scene';
import { installShims } from './shims';

const base = new URL('.', document.baseURI).href;
globalThis.__t = (source, ...values) => translate(source, values);
globalThis.studioScene = scene;
installShims(window, base, DIL, storage);
document.documentElement.lang = DIL;
translatePage(document, translate);
channel.connect();
