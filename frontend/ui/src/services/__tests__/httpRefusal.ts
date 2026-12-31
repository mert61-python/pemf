// Author: mertaygn, cglrgrkn
/** `apiPost` / `apiGet` sahteleyen testler: sunucunun reddini `apiClient`ın verdiği biçimde (sınıflanmış) çağırana iletir. */
import type { ApiOpts } from "@/services/apiClient";
import { classifyApiError } from "@/services/apiErrors";

export function refuse(opts: Pick<ApiOpts, "onHttpError"> | undefined, status: number, detail?: string): void {
  const body = detail === undefined ? undefined : { detail };
  const error = classifyApiError(status, body);
  opts?.onHttpError?.(status, error.text ?? undefined, body, error);
}
