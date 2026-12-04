export type ProviderFailure = {
  scope: "provider" | "endpoint" | "none";
  acceptance: "rejected" | "uncertain";
  retryAfterMs: number | null;
};

export class InferenceError extends Error {
  constructor(
    readonly code: string,
    readonly retryable = true,
    readonly stage?: "response_json" | "response_schema",
    readonly field?: string,
    readonly failure?: ProviderFailure,
  ) {
    super(code);
  }
}

function retryAfter(value: string | null) {
  if (!value) return null;
  const ms = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.min(3600000, Math.max(1000, ms)) : null;
}

/** Read only a bounded error code. Messages and bodies must never escape transport. */
export async function httpFailure(response: Response): Promise<InferenceError> {
  let code: unknown;
  const reader = response.body?.getReader();
  if (reader) {
    try {
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 16384) break;
        chunks.push(value);
      }
      if (size <= 16384) {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        code = body?.error?.code ?? body?.error?.type;
      }
    } catch {
      // Malformed/truncated errors retain their HTTP classification.
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  const status = response.status;
  const credit =
    status === 402 ||
    (status === 429 &&
      ["insufficient_quota", "insufficient_balance"].includes(String(code)));
  const authentication = status === 401 || status === 403;
  const retryable =
    !credit && !authentication && (status === 429 || status >= 500);
  return new InferenceError(
    credit
      ? "provider_credit_exhausted"
      : authentication
        ? "provider_authentication"
        : status === 429
          ? "provider_rate_limited"
          : status >= 500
            ? "provider_unavailable"
            : "provider_invalid_request",
    retryable,
    undefined,
    undefined,
    {
      scope:
        credit || authentication ? "provider" : retryable ? "endpoint" : "none",
      acceptance: status >= 500 ? "uncertain" : "rejected",
      retryAfterMs: retryable
        ? retryAfter(response.headers.get("retry-after"))
        : null,
    },
  );
}
