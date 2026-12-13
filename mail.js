/* Email from The POD's own address, sent through Resend (resend.com).
   Set the secret RESEND_API_KEY in Cloudflare (Production) after thepodafrica.com is verified in Resend.
   Without the secret, nothing is sent and nothing breaks. MAIL_FROM can override the sender. */
export async function sendMail(env, { to, subject, text, html }) {
  const key = String(env.RESEND_API_KEY || "").trim();
  if (!key || !to) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env.MAIL_FROM || "Josh Ochu, The POD <josh.ochu@thepodafrica.com>",
        reply_to: env.MAIL_REPLY_TO || "josh.ochu@thepodafrica.com",
        to: [to], subject, text, html
      }),
      signal: AbortSignal.timeout(8000)
    });
    return r.ok;
  } catch (e) { return false; }
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* A plain, branded letter: paragraphs, an optional button, Josh's signature. */
export function letter(paragraphs, button) {
  const p = paragraphs.map(x => `<p style="margin:0 0 14px">${esc(x)}</p>`).join("");
  const b = button ? `<p style="margin:22px 0"><a href="${esc(button.href)}" style="background:#0A1530;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:bold;display:inline-block">${esc(button.label)}</a></p>` : "";
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#f4f1ea;font-family:Arial,Helvetica,sans-serif;color:#1d1d1f">
<div style="max-width:560px;margin:0 auto;padding:28px 18px"><div style="background:#ffffff;border-radius:10px;padding:28px 26px;font-size:16px;line-height:1.55">
<img src="https://thepodafrica.com/brand/logo-horizontal.png" alt="The POD" style="height:38px;margin-bottom:20px">
${p}${b}<p style="margin:22px 0 0">Josh Ochu<br><span style="color:#666;font-size:14px">Founder &amp; CEO, The POD Human Potential Lab<br>thepodafrica.com</span></p>
</div><p style="color:#888;font-size:12px;text-align:center;margin-top:14px">You are receiving this because you registered at thepodafrica.com. Reply to this email with any question.</p></div></body></html>`;
  const text = paragraphs.join("\n\n") + (button ? "\n\n" + button.label + ": " + button.href : "") + "\n\nJosh Ochu\nFounder & CEO, The POD Human Potential Lab\nthepodafrica.com";
  return { html, text };
}
