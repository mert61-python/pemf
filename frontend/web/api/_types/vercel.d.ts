/* Vercel Node işlevinin istek / yanıt nesnesi: node http + Vercel'in çalışma anında eklediği yardımcılar (siteninkilerin kullandığı kadar).
 * `@vercel/node` paketi yalnız bu iki tür için duruyordu ve 137 geliştirme paketi getiriyordu (Y797). `_types` → Vercel yok sayar. */
import type { IncomingMessage, ServerResponse } from 'node:http'

export type VercelRequest = IncomingMessage & {
  query: { [key: string]: string | string[] }
  cookies: { [key: string]: string }
  body: unknown
}

export type VercelResponse = ServerResponse & {
  json: (body: unknown) => VercelResponse
  status: (code: number) => VercelResponse
  redirect: (statusOrUrl: string | number, url?: string) => VercelResponse
}
