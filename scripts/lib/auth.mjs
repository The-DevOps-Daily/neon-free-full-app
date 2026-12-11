// Managed Better Auth over plain HTTP, the way a browser does it: send an
// Origin, keep the session cookie, ask /token for the JWT.
import { fetchT } from "./run.mjs";

const ORIGIN = process.env.APP_ORIGIN || "http://localhost:5173";

export async function betterAuth(baseUrl, path, body, cookie) {
  const r = await fetchT(`${baseUrl}${path}`, {
    method: body ? "POST" : "GET",
    headers: { origin: ORIGIN, ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  const setCookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  return { status: r.status, ok: r.ok, json, text, cookie: setCookie };
}

// Sign up or sign in, then exchange the session cookie for a JWT.
export async function jwtFor(baseUrl, { email, password, name }, mode = "sign-in") {
  const path = mode === "sign-up" ? "/sign-up/email" : "/sign-in/email";
  const s = await betterAuth(baseUrl, path, mode === "sign-up" ? { email, password, name } : { email, password });
  // `stage` says which call failed, so a refused sign-in is never confused with a /token error.
  if (!s.ok) return { ok: false, stage: "sign-in", status: s.status, text: s.text };
  const t = await betterAuth(baseUrl, "/token", null, s.cookie);
  if (!t.ok || !t.json?.token) return { ok: false, stage: "token", status: t.status, text: t.text };
  return { ok: true, jwt: t.json.token, userId: s.json?.user?.id };
}
