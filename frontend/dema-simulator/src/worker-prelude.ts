/** Voksel işçisinin hazırlığı: hocanın işçisi göreli adres ister ve metinlerini `__t` ile yazar; dil işçinin adında gelir. */
import { translate } from './i18n';
import { studioFetch } from './shims';

const scope = globalThis as unknown as { name: string; fetch: typeof fetch; __t: unknown };
const language = scope.name === 'en' ? 'en' : 'tr';
scope.__t = (source: string, ...values: unknown[]) => translate(source, values, language);
scope.fetch = studioFetch(scope.fetch.bind(globalThis), new URL(/* @vite-ignore */ '../', import.meta.url).href);
