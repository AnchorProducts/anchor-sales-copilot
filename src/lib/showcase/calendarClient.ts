/* The browser half of the showcase calendar: one fetch wrapper that never
 * throws. The app's own routes read the session cookie, so no token is sent. */

export type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

export async function calendarFetch<T>(
  path: string,
  init: { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown } = {}
): Promise<Result<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? "GET",
      headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
  } catch {
    return { ok: false, status: 0, error: "Couldn't reach the server. Check your connection and try again." };
  }
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.ok) return { ok: true, data: (json ?? {}) as T };
  const error =
    typeof json?.error === "string" && json.error
      ? json.error
      : res.status === 401
      ? "Your session expired. Sign in again."
      : "Something went wrong. Try again.";
  return { ok: false, status: res.status, error };
}
