/** Hocanın betiklerinden ÖNCE koşar: çeviri, yalıtılmış sayfa uyarlamaları, uygulama kanalı, alan dosyası. */
import { DIL, translate } from './i18n';
import { channel, storage } from './host';
import { translatePage } from './page-text';
import { scene } from './scene';
import { installShims } from './shims';
import { loadUnitFields } from './unit-fields';

const base = new URL('.', document.baseURI).href;
globalThis.__t = (source, ...values) => translate(source, values);
globalThis.studioScene = scene;
installShims(window, base, DIL, storage);
document.documentElement.lang = DIL;
translatePage(document, translate);
scene.fieldsSettled = loadUnitFields(scene, base, __UNIT_FIELDS__);
channel.connect();
