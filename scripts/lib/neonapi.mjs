import { fetchT } from "./run.mjs";

// Minimal Neon API client. The key is read from .secrets.env, never argv.
export function neonApi(key) {
  return async function api(method, path, body) {
    const r = await fetchT(`https://console.neon.tech/api/v2${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`${method} ${path} ${r.status}: ${text}`);
    return text ? JSON.parse(text) : null;
  };
}

export async function waitOps(api, projectId) {
  for (;;) {
    const { operations } = await api("GET", `/projects/${projectId}/operations?limit=50`);
    if (operations.every((o) => ["finished", "skipped", "cancelled"].includes(o.status))) return;
    if (operations.some((o) => o.status === "failed")) throw new Error("operation failed");
    await new Promise((r) => setTimeout(r, 500));
  }
}
