/**
 * The back office's API as the script calls it: signed in with the owner's cookie, as the browser
 * is, speaking the hub API version the apps speak.
 */
export type Office = <T = Record<string, unknown>>(
  method: string,
  path: string,
  body?: unknown,
) => Promise<T>;

export function officeClient(hubUrl: string): Office & { cookie(): string } {
  let cookie = "";
  const call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const response = await fetch(`${hubUrl}${path}`, {
      method,
      headers: {
        "x-openkedai-api": "2",
        ...(body !== undefined && { "content-type": "application/json" }),
        ...(cookie && { cookie }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0] ?? "";
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
    return (text ? JSON.parse(text) : {}) as T;
  };
  return Object.assign(call, { cookie: () => cookie });
}

/** A pairing code for one more device. */
export async function pairingCode(office: Office): Promise<string> {
  return (await office<{ code: string }>("POST", "/api/admin/pairing")).code;
}
