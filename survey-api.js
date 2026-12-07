/* The POD listening survey: /survey page posts here. Answers are stored for Josh (and Claude) to read. */
import { notifyJosh, firstName } from "./notify.js";

const json = (b, s = 200) => Response.json(b, { status: s });
const clip = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
const list = (v, n) => (Array.isArray(v) ? v : []).map(x => clip(x, 120)).filter(Boolean).slice(0, n);

async function ensureTable(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS survey_responses (
    id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, source TEXT,
    met TEXT, met_other TEXT, met_when TEXT,
    change_wanted TEXT, sounds_like TEXT, tried TEXT, if_changed TEXT,
    changed_after TEXT, remembered TEXT, recommend INTEGER,
    interests TEXT, quote_permission TEXT,
    name TEXT, contact TEXT, location TEXT, age_range TEXT, contact_ok INTEGER)`).run();
}

function adminOk(request, env) {
  const keys = [env.BLUEPRINT_ADMIN_KEY, env.POD_ADMIN_KEY].filter(Boolean);
  const given = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  return keys.length > 0 && keys.includes(given);
}

export async function handleSurvey(request, env, url) {
  try {
    await ensureTable(env);
    if (url.pathname === "/api/survey" && request.method === "POST") {
      let d; try { d = await request.json(); } catch { d = null; }
      if (!d || d.website) return json({ success: true }); // honeypot
      const met = list(d.met, 12), change = clip(d.change_wanted, 2000);
      if (!met.length || !change) return json({ success: false, error: "Please answer the first question and tell us what you most want to change." }, 400);
      let rec = parseInt(d.recommend, 10); if (!(rec >= 0 && rec <= 10)) rec = null;
      const quote = ["name", "first", "no"].includes(d.quote_permission) ? d.quote_permission : "no";
      const r = await env.DB.prepare(`INSERT INTO survey_responses (created_at, source, met, met_other, met_when, change_wanted, sounds_like, tried, if_changed,
        changed_after, remembered, recommend, interests, quote_permission, name, contact, location, age_range, contact_ok)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
        new Date().toISOString(), clip(d.source, 60), JSON.stringify(met), clip(d.met_other, 200), clip(d.met_when, 40),
        change, JSON.stringify(list(d.sounds_like, 12)), clip(d.tried, 2000), clip(d.if_changed, 2000),
        clip(d.changed_after, 2000), clip(d.remembered, 500), rec, JSON.stringify(list(d.interests, 10)), quote,
        clip(d.name, 100), clip(d.contact, 120), clip(d.location, 100), clip(d.age_range, 20), d.contact_ok ? 1 : 0).run();
      const n = await env.DB.prepare("SELECT COUNT(*) c FROM survey_responses").first();
      try {
        await notifyJosh(env, { title: "New survey response (" + (n ? n.c : "?") + " so far)",
          message: (d.name ? firstName(d.name) : "Someone") + " has answered the listening survey. Open the survey admin page to read it.",
          click: url.origin + "/survey-admin", tags: "memo" });
      } catch (e) {}
      return json({ success: true, id: r.meta.last_row_id });
    }
    if (url.pathname === "/api/survey/admin") {
      if (!adminOk(request, env)) return json({ success: false, error: "Not authorised." }, 401);
      const { results } = await env.DB.prepare("SELECT * FROM survey_responses ORDER BY id DESC LIMIT 1000").all();
      return json({ success: true, rows: results });
    }
    return json({ success: false, error: "Not found." }, 404);
  } catch (e) {
    return json({ success: false, error: "We could not save your answers. Please try again." }, 500);
  }
}
