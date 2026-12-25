// Kommentar-Dienst für mowobyte.github.io
// Speichert Kommentare in Cloudflare Workers KV. Neue Kommentare sind erst sichtbar,
// wenn sie auf /admin freigegeben wurden.

const PAGES = ["testbild", "ackerglueck", "patches"];
const MAX_NAME = 40;
const MAX_TEXT = 2000;
const MIN_FILL_MS = 3000; // schneller ausgefüllt = wahrscheinlich ein Bot
const RATE_WINDOW_MIN = 10; // höchstens RATE_MAX Kommentare je Besucher in diesem Zeitraum
const RATE_MAX = 3;

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    try {
      if (url.pathname === "/api/comments") return await api(req, env, url, ctx);
      if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) return await admin(req, env, url);
      if (url.pathname === "/") return text("Mowobyte Kommentare");
      return text("Nicht gefunden", 404);
    } catch (e) {
      console.error(e);
      return text("Fehler", 500);
    }
  },
};

/* ---------- öffentliche API ---------- */

function cors(env, req) {
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim());
  const origin = req.headers.get("Origin") || "";
  const h = { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" };
  if (allowed.includes(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}

async function api(req, env, url, ctx) {
  const h = cors(env, req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });

  if (req.method === "GET") {
    const page = url.searchParams.get("page");
    if (!PAGES.includes(page)) return json({ error: "page" }, 400, h);
    const list = (await env.KV.get("approved:" + page, "json")) || [];
    return json({ comments: list.map(({ id, name, text, created }) => ({ id, name, text, created })) }, 200, { ...h, "Cache-Control": "public, max-age=60" });
  }

  if (req.method === "POST") {
    if (!h["Access-Control-Allow-Origin"]) return json({ error: "origin" }, 403, h);
    let b;
    try { b = await req.json(); } catch { return json({ error: "json" }, 400, h); }
    const page = String(b.page || "");
    const name = clean(b.name, MAX_NAME);
    const body = clean(b.text, MAX_TEXT, true);
    const lang = b.lang === "en" ? "en" : "de";
    if (!PAGES.includes(page)) return json({ error: "page" }, 400, h);
    if (!name || !body) return json({ error: "empty" }, 400, h);
    // Spamschutz: verstecktes Feld muss leer sein, Formular nicht zu schnell abgeschickt
    if (b.website) return json({ ok: true }, 202, h);
    if (!b.t || Date.now() - Number(b.t) < MIN_FILL_MS) return json({ ok: true }, 202, h);
    if ((body.match(/https?:\/\//gi) || []).length > 2) return json({ ok: true }, 202, h);

    // Zählung je Besucher: nur ein Hash aus IP, Datum und Geheimnis, keine IP gespeichert, verfällt nach 10 Minuten
    const ip = req.headers.get("CF-Connecting-IP") || "";
    const who = await sha256(ip + "|" + new Date().toISOString().slice(0, 10) + "|" + (env.ADMIN_PASSWORD || ""));
    const n = Number(await env.KV.get("rate:" + who)) || 0;
    if (n >= RATE_MAX) return json({ error: "rate" }, 429, h);
    await env.KV.put("rate:" + who, String(n + 1), { expirationTtl: RATE_WINDOW_MIN * 60 });

    const created = Date.now();
    const id = created.toString(36) + "-" + crypto.randomUUID().slice(0, 8);
    await env.KV.put("pending:" + id, JSON.stringify({ id, page, name, text: body, lang, created }));
    // E-Mail an den Betreiber über Resend, ohne Name und Text des Kommentars
    if (env.RESEND_API_KEY && env.NOTIFY_EMAIL) {
      const where = PAGE_NAMES[page] || page;
      const link = url.origin + "/admin";
      ctx.waitUntil(fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: "Mowobyte Kommentare <onboarding@resend.dev>",
          to: [env.NOTIFY_EMAIL],
          subject: "Neuer Kommentar zu " + where,
          text: "Zu " + where + " wartet ein neuer Kommentar auf Freigabe.\n\nFreigabeseite: " + link + "\n",
          html: `<p>Zu <b>${esc(where)}</b> wartet ein neuer Kommentar auf Freigabe.</p><p><a href="${esc(link)}">Zur Freigabeseite</a></p>`,
        }),
      }).then((r) => { if (!r.ok) console.error("Resend", r.status); }).catch((e) => console.error(e)));
    }
    return json({ ok: true, pending: true }, 202, h);
  }
  return json({ error: "method" }, 405, h);
}

function clean(v, max, multiline) {
  let s = String(v ?? "").normalize("NFC");
  s = multiline ? s.replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n") : s.replace(/\s+/g, " ");
  s = s.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim();
  return s.length > max ? "" : s;
}

/* ---------- Freigabeseite ---------- */

async function admin(req, env, url) {
  if (!env.ADMIN_PASSWORD || !(await authorized(req, env))) {
    return new Response("Anmeldung nötig", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Mowobyte Kommentare", charset="UTF-8"', "Cache-Control": "no-store" } });
  }
  if (req.method === "POST") {
    // Schutz gegen fremde Seiten, die Formulare hierher schicken
    const origin = req.headers.get("Origin");
    if (origin && origin !== url.origin) return text("Falsche Herkunft", 403);
    const f = await req.formData();
    const id = String(f.get("id") || "");
    const page = String(f.get("page") || "");
    const act = f.get("action");
    if (/^[a-z0-9-]+$/.test(id) && PAGES.includes(page)) {
      const key = "approved:" + page;
      const list = (await env.KV.get(key, "json")) || [];
      if (act === "approve") {
        const c = await env.KV.get("pending:" + id, "json");
        if (c && !list.some((x) => x.id === id)) { list.push(c); list.sort((x, y) => x.created - y.created); await env.KV.put(key, JSON.stringify(list)); }
        await env.KV.delete("pending:" + id);
      }
      if (act === "hide") {
        const c = list.find((x) => x.id === id);
        if (c) { await env.KV.put("pending:" + id, JSON.stringify(c)); await env.KV.put(key, JSON.stringify(list.filter((x) => x.id !== id))); }
      }
      if (act === "delete") {
        await env.KV.delete("pending:" + id);
        if (list.some((x) => x.id === id)) await env.KV.put(key, JSON.stringify(list.filter((x) => x.id !== id)));
      }
    }
    return new Response(null, { status: 303, headers: { Location: "/admin" } });
  }
  const keys = (await env.KV.list({ prefix: "pending:", limit: 200 })).keys;
  const pending = (await Promise.all(keys.map((k) => env.KV.get(k.name, "json")))).filter(Boolean).sort((x, y) => y.created - x.created);
  const live = (await Promise.all(PAGES.map((p) => env.KV.get("approved:" + p, "json")))).flatMap((l) => l || []).sort((x, y) => y.created - x.created).slice(0, 100);
  return new Response(adminPage(pending, live), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY" } });
}

async function authorized(req, env) {
  const h = req.headers.get("Authorization") || "";
  if (!h.startsWith("Basic ")) return false;
  let pw = "";
  try { pw = new TextDecoder().decode(Uint8Array.from(atob(h.slice(6)), (c) => c.charCodeAt(0))).split(":").slice(1).join(":"); } catch { return false; }
  // Vergleich der Hashes, damit die Laufzeit nichts über das Passwort verrät
  return (await sha256(pw)) === (await sha256(env.ADMIN_PASSWORD));
}

const PAGE_NAMES = { testbild: "N64 PAL Testbild", ackerglueck: "Ackerglück 64", patches: "SRAM-Save-Patches" };

function adminPage(pending, live) {
  const row = (c, buttons) => `<article>
    <header><b>${esc(c.name)}</b> <span>${esc(PAGE_NAMES[c.page] || c.page)} · ${c.lang === "en" ? "EN" : "DE"} · ${new Date(c.created).toLocaleString("de-DE", { timeZone: "Europe/Berlin" })}</span></header>
    <p>${esc(c.text)}</p>
    <div>${buttons.map(([a, l]) => `<form method="post"><input type="hidden" name="id" value="${esc(c.id)}"><input type="hidden" name="page" value="${esc(c.page)}"><button name="action" value="${a}" class="${a}">${l}</button></form>`).join("")}</div>
  </article>`;
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Kommentare freigeben</title><style>
body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#f1f2f6;color:#14161f}
main{max-width:760px;margin:0 auto;padding:16px}
h1{font-size:26px;margin:8px 0 4px}h2{font-size:19px;margin:28px 0 10px}
article{background:#fff;border-radius:12px;padding:14px 16px;margin-bottom:12px;border-left:6px solid #1d3fb8}
article header span{color:#4a4f60;font-size:14px}
article p{white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0 12px}
article div{display:flex;gap:10px;flex-wrap:wrap}form{margin:0}
button{font:inherit;font-weight:600;min-height:44px;padding:8px 18px;border-radius:10px;border:0;cursor:pointer}
.approve{background:#139a43;color:#fff}.delete{background:#e2231a;color:#fff}.hide{background:#d9dbe3;color:#14161f}
.empty{color:#4a4f60}
@media(prefers-color-scheme:dark){body{background:#12141c;color:#eef0f6}article{background:#1b1e2a}article header span,.empty{color:#b4b9c8}.hide{background:#2c3040;color:#eef0f6}}
</style></head><body><main>
<h1>Kommentare freigeben</h1>
<h2>Warten auf Freigabe (${pending.length})</h2>
${pending.length ? pending.map((c) => row(c, [["approve", "Freigeben"], ["delete", "Löschen"]])).join("") : '<p class="empty">Keine neuen Kommentare.</p>'}
<h2>Veröffentlicht (neueste ${live.length})</h2>
${live.length ? live.map((c) => row(c, [["hide", "Verbergen"], ["delete", "Löschen"]])).join("") : '<p class="empty">Noch keine veröffentlichten Kommentare.</p>'}
</main></body></html>`;
}

/* ---------- Hilfsfunktionen ---------- */

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
async function sha256(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function json(o, status = 200, headers = {}) {
  return new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });
}
function text(s, status = 200) {
  return new Response(s, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
