/* Free MAHPP introduction sessions: sign-ups, the admin list, the meeting link and the calendar file.
   /intro (page) posts to /api/intro. Josh sees everyone on /intro-admin, sets the meeting link there,
   and every registrant joins through one fixed address, /intro/join, which forwards to that link. */
import { notifyJosh, firstName } from "./notify.js";
import { sendMail, letter } from "./mail.js";

export const INTRO = {
  id: "mahpp-intro-2026-12-14",
  title: "Free MAHPP introduction with Josh Ochu",
  label: "Monday 14 December 2026, 7:00 to 8:00pm (WAT)",
  start: "20261214T180000Z", end: "20261214T190000Z",        // 7 to 8pm in Lagos (UTC+1)
  startMs: Date.UTC(2026, 11, 14, 18, 0), endMs: Date.UTC(2026, 11, 14, 19, 0)
};

const json = (b, s = 200) => Response.json(b, { status: s });
const clip = (v, n) => String(v == null ? "" : v).trim().slice(0, n);

async function ensureTables(env) {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS intro_registrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT,
      name TEXT NOT NULL, whatsapp TEXT NOT NULL, email TEXT, goal TEXT, heard TEXT, source TEXT,
      attended INTEGER DEFAULT 0, contacted TEXT, UNIQUE(event, whatsapp))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS intro_settings (event TEXT PRIMARY KEY, meet_link TEXT, updated_at TEXT)`)
  ]);
}

/* Nigerian numbers in any common form (0803..., +234 803..., 234803...) become 2348031234567.
   Other international numbers keep their digits (8 to 15 of them). */
export function normalisePhone(raw) {
  let d = String(raw || "").replace(/[^\d+]/g, "");
  const plus = d.startsWith("+");
  d = d.replace(/\D/g, "");
  if (!plus && d.startsWith("00")) d = d.slice(2);
  if (/^0[789]\d{9}$/.test(d)) return "234" + d.slice(1);
  if (/^234[789]\d{9}$/.test(d)) return d;
  if (/^2340[789]\d{9}$/.test(d)) return "234" + d.slice(4);
  if (/^[789][01]\d{8}$/.test(d)) return "234" + d;
  if ((plus || d.length >= 11) && d.length >= 8 && d.length <= 15 && !d.startsWith("0")) return d;
  return "";
}

function adminOk(request, env) {
  const keys = [env.BLUEPRINT_ADMIN_KEY, env.POD_ADMIN_KEY].filter(Boolean);
  const given = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  return keys.length > 0 && keys.includes(given);
}

async function meetLink(env) {
  const r = await env.DB.prepare("SELECT meet_link FROM intro_settings WHERE event = ?").bind(INTRO.id).first();
  return r && r.meet_link ? r.meet_link : "";
}

async function register(request, env, url) {
  let d; try { d = await request.json(); } catch { d = null; }
  if (!d || d.website) return json({ success: true });                           // honeypot
  const name = clip(d.name, 80), phone = normalisePhone(d.whatsapp);
  const email = clip(d.email, 120).toLowerCase();
  if (name.length < 2) return json({ success: false, error: "Please enter your name." }, 400);
  if (!phone) return json({ success: false, error: "Please enter a WhatsApp number we can reach, for example 0803 123 4567." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ success: false, error: "Please enter your email address, so we can send your joining link and reminders." }, 400);
  if (Date.now() > INTRO.endMs) return json({ success: false, error: "This session has already taken place. Message us on WhatsApp to hear about the next one." }, 400);
  const now = new Date().toISOString();
  const existing = await env.DB.prepare("SELECT id FROM intro_registrations WHERE event = ? AND whatsapp = ?").bind(INTRO.id, phone).first();
  if (existing) {
    await env.DB.prepare(`UPDATE intro_registrations SET name = ?, email = COALESCE(NULLIF(?, ''), email),
      goal = COALESCE(NULLIF(?, ''), goal), heard = COALESCE(NULLIF(?, ''), heard), updated_at = ? WHERE id = ?`)
      .bind(name, email, clip(d.goal, 1000), clip(d.heard, 60), now, existing.id).run();
    return json({ success: true, again: true });
  }
  await env.DB.prepare(`INSERT INTO intro_registrations (event, created_at, name, whatsapp, email, goal, heard, source)
    VALUES (?,?,?,?,?,?,?,?)`).bind(INTRO.id, now, name, phone, email, clip(d.goal, 1000), clip(d.heard, 60), clip(d.source, 60)).run();
  const row = await env.DB.prepare("SELECT * FROM intro_registrations WHERE event = ? AND whatsapp = ?").bind(INTRO.id, phone).first();
  if (row) await sendStep(env, row, "confirm");
  const n = await env.DB.prepare("SELECT COUNT(*) c FROM intro_registrations WHERE event = ?").bind(INTRO.id).first();
  await notifyJosh(env, {
    title: "New sign-up: MAHPP intro (" + (n ? n.c : "?") + " so far)",
    message: firstName(name) + " has saved a place for Monday 14 December. Open the intro admin page to see their answer.",
    click: url.origin + "/intro-admin", tags: "tada"
  });
  return json({ success: true });
}

async function admin(request, env) {
  if (!adminOk(request, env)) return json({ success: false, error: "Not authorised." }, 401);
  const { results } = await env.DB.prepare("SELECT * FROM intro_registrations WHERE event = ? ORDER BY id DESC").bind(INTRO.id).all();
  return json({ success: true, event: INTRO, meet_link: await meetLink(env), rows: results });
}

async function adminUpdate(request, env) {
  if (!adminOk(request, env)) return json({ success: false, error: "Not authorised." }, 401);
  let d; try { d = await request.json(); } catch { d = {}; }
  const now = new Date().toISOString();
  if (typeof d.meet_link === "string") {
    const link = d.meet_link.trim();
    if (link && !/^https:\/\/(meet\.google\.com|([a-z0-9-]+\.)?zoom\.us|teams\.microsoft\.com|teams\.live\.com)\/\S+$/i.test(link)) {
      return json({ success: false, error: "Please paste a Google Meet, Zoom or Teams link starting with https://" }, 400);
    }
    await env.DB.prepare(`INSERT INTO intro_settings (event, meet_link, updated_at) VALUES (?,?,?)
      ON CONFLICT(event) DO UPDATE SET meet_link = excluded.meet_link, updated_at = excluded.updated_at`).bind(INTRO.id, link, now).run();
    return json({ success: true });
  }
  const id = parseInt(d.id, 10);
  if (!id) return json({ success: false, error: "Missing id." }, 400);
  if ("attended" in d) await env.DB.prepare("UPDATE intro_registrations SET attended = ?, updated_at = ? WHERE id = ?").bind(d.attended ? 1 : 0, now, id).run();
  if (typeof d.contacted === "string") await env.DB.prepare("UPDATE intro_registrations SET contacted = ?, updated_at = ? WHERE id = ?").bind(clip(d.contacted, 200), now, id).run();
  return json({ success: true });
}

/* /intro/calendar.ics: one event with two reminders, joining through /intro/join */
function calendar(url) {
  const join = url.origin + "/intro/join";
  const esc = s => s.replace(/[\\,;]/g, m => "\\" + m).replace(/\n/g, "\\n");
  const body = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//The POD//MAHPP intro//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", "UID:" + INTRO.id + "@thepodafrica.com", "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z",
    "DTSTART:" + INTRO.start, "DTEND:" + INTRO.end, "SUMMARY:" + esc(INTRO.title),
    "DESCRIPTION:" + esc("Join here: " + join + "\nBring a pen and paper. Questions? WhatsApp 0916 866 7061."),
    "LOCATION:" + esc(join), "URL:" + join,
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + esc(INTRO.title + " starts in 1 hour"), "TRIGGER:-PT1H", "END:VALARM",
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + esc(INTRO.title + " starts in 10 minutes"), "TRIGGER:-PT10M", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
  return new Response(body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="mahpp-introduction.ics"' } });
}

function holding(message) {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>MAHPP introduction | The POD</title><link rel="icon" type="image/png" href="/brand/favicon.png"><link rel="stylesheet" href="/garden.css"></head>
<body><main class="wrap" style="max-width:560px;margin:60px auto;text-align:center"><img src="/brand/logo-horizontal.png" alt="The POD" style="height:44px;margin-bottom:24px">
<h1 style="font-size:30px">Free MAHPP introduction</h1><p class="lead">${INTRO.label}, online.</p><p>${message}</p>
<p><a class="btn" href="/intro/calendar.ics">Add to my calendar</a></p><p class="small"><a href="https://wa.me/2349168667061">Questions? WhatsApp us</a> · <a href="/mahpp">About MAHPP</a></p></main></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

/* /intro/join: forwards to the meeting link from 30 minutes before the start until the day after */
async function join(env) {
  const now = Date.now();
  if (now > INTRO.endMs + 12 * 3600e3) return holding("This session has ended. Thank you to everyone who joined. Message us on WhatsApp to hear about the next one.");
  const link = await meetLink(env);
  if (link && now >= INTRO.startMs - 30 * 60e3) return Response.redirect(link, 302);
  return holding(link ? "The room opens here at 6:30pm on Monday. Keep this page: it is your joining link." : "Your joining link will open here on Monday from 6:30pm. Keep this page saved.");
}

export async function handleIntro(request, env, url) {
  try {
    if (url.pathname === "/intro/calendar.ics") return calendar(url);
    await ensureTables(env);
    if (url.pathname === "/intro/join") return await join(env);
    if (url.pathname === "/api/intro" && request.method === "POST") return await register(request, env, url);
    if (url.pathname === "/api/intro/admin" && request.method === "GET") return await admin(request, env);
    if (url.pathname === "/api/intro/admin" && request.method === "POST") return await adminUpdate(request, env);
    return json({ success: false, error: "Not found." }, 404);
  } catch (e) {
    return json({ success: false, error: "Something went wrong. Please try again, or message us on WhatsApp." }, 500);
  }
}

/* Automatic emails: a confirmation on sign-up, a reminder at 8am on the day, and one 15 minutes before.
   Each one sent is recorded in "contacted" (confirm-email, morning-email, soon-email), so nobody gets it twice. */
const JOIN = "https://thepodafrica.com/intro/join";
const STEPS = {
  confirm: f => ({ subject: "Your place is saved: free MAHPP introduction, Monday 7pm", ...letter([
    "Hi " + f + ",",
    "Thank you for saving your place at the free introduction to the Mind Alignment & Human Potential Program, on Monday 14 December, 7 to 8pm (WAT), online.",
    "Your joining link is thepodafrica.com/intro/join. It opens from 6:30pm on Monday, so keep this email. Bring a pen and paper; we'll write together.",
    "I'm looking forward to seeing you."
  ], { label: "Add it to my calendar", href: "https://thepodafrica.com/intro/calendar.ics" }) }),
  morning: f => ({ subject: "Tonight at 7pm: your free MAHPP introduction", ...letter([
    "Good morning " + f + ",",
    "A quick reminder: the free MAHPP introduction is tonight, 7 to 8pm (WAT).",
    "Join from your phone or laptop at thepodafrica.com/intro/join. The room opens from 6:30pm. Have a pen and paper ready.",
    "See you tonight."
  ], { label: "My joining link", href: JOIN }) }),
  soon: f => ({ subject: "We start in 15 minutes", ...letter([
    f + ", we start in 15 minutes.",
    "Tap the button below to join. Bring a pen and paper."
  ], { label: "Join now", href: JOIN }) })
};

async function sendStep(env, row, step) {
  const tag = step + "-email";
  if (!row.email || String(row.contacted || "").split(",").includes(tag)) return false;
  const m = STEPS[step](firstName(row.name));
  const ok = await sendMail(env, { to: row.email, subject: m.subject, text: m.text, html: m.html });
  if (ok) {
    const contacted = (row.contacted ? row.contacted + "," : "") + tag;
    await env.DB.prepare("UPDATE intro_registrations SET contacted = ? WHERE id = ?").bind(contacted, row.id).run();
    row.contacted = contacted;
  }
  return ok;
}

/* Runs every 5 minutes from the Cloudflare schedule (see wrangler.jsonc). */
export async function introSchedule(env) {
  if (!env.RESEND_API_KEY) return;
  await ensureTables(env);
  const now = Date.now();
  if (now > INTRO.endMs) return;
  const { results } = await env.DB.prepare("SELECT * FROM intro_registrations WHERE event = ? AND email <> ''").bind(INTRO.id).all();
  const morningAt = INTRO.startMs - 11 * 3600e3;      // 8am in Lagos
  const soonAt = INTRO.startMs - 15 * 60e3;           // 6:45pm
  for (const row of results || []) {
    if (now < INTRO.startMs) await sendStep(env, row, "confirm");
    if (now >= morningAt && now < soonAt && Date.parse(row.created_at) < morningAt) await sendStep(env, row, "morning");
    if (now >= soonAt && now < INTRO.startMs + 20 * 60e3) await sendStep(env, row, "soon");
  }
}
