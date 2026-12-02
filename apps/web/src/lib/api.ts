export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type ApiInit = Omit<RequestInit, 'body'> & { json?: unknown; form?: FormData };

/** Same-origin fetch to the API. The session lives in an httpOnly cookie, so no token handling here. */
export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const { json, form, headers, ...rest } = init;
  const res = await fetch(`/api${path}`, {
    ...rest,
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    // FormData sets its own multipart Content-Type with the boundary.
    body: json !== undefined ? JSON.stringify(json) : form,
  });

  if (res.status === 204) return undefined as T;
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, errorMessage(body, res.statusText), body);
  }
  return body as T;
}

/** The API's message, plus the first field error for validation failures. */
function errorMessage(body: unknown, fallback: string): string {
  if (!body || typeof body !== 'object') return fallback;
  const { message, issues } = body as { message?: unknown; issues?: { path: string; message: string }[] };
  const text = typeof message === 'string' ? message : Array.isArray(message) ? message.join('. ') : fallback;
  const first = Array.isArray(issues) ? issues[0] : undefined;
  return first ? `${text}: ${first.path ? `${first.path} – ` : ''}${first.message}` : text;
}
