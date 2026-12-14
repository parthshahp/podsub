import { ANKI_CONNECT_URL, ANKI_SYNC_TIMEOUT_MS, ANKI_TIMEOUT_MS } from "../config.js";

export function ankiConnectUrl(): URL {
  const url = new URL(ANKI_CONNECT_URL);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Blocked non-http(s) AnkiConnect URL: ${url.protocol}`);
  }
  return url;
}

export function postAnkiConnect(
  url: URL,
  action: string,
  params: Record<string, unknown>,
  version = 6,
): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, version, params }),
    signal: AbortSignal.timeout(action === "sync" ? ANKI_SYNC_TIMEOUT_MS : ANKI_TIMEOUT_MS),
  });
}
