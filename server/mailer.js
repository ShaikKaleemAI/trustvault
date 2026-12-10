'use strict';
/* Transactional email through Brevo (https://developers.brevo.com/reference/sendtransacemail).
   Without BREVO_API_KEY: development prints the code to the console; production refuses to send (so verification can never be silently skipped). */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function template({ name, code, purpose, minutes }) {
  const reset = purpose === 'reset';
  const title = reset ? 'Reset your password' : 'Verify your email';
  const lead = reset ? 'Use this code to choose a new TrustVault password.' : 'Use this code to finish creating your TrustVault account.';
  const subject = `${code} is your TrustVault ${reset ? 'password reset' : 'verification'} code`;
  const text = `Hi ${name || 'there'},\n\n${lead}\n\nYour code: ${code}\n\nIt expires in ${minutes} minutes. If you didn't ask for this, you can ignore this email — nobody can use the code without access to your inbox.\n\n— TrustVault`;
  const html = `<!doctype html><html><body style="margin:0;background:#f3f7f5;font-family:Arial,Helvetica,sans-serif;color:#0f2a20">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;width:100%;background:#ffffff;border-radius:16px;border:1px solid #e2e8e5">
<tr><td style="padding:28px 32px 8px;font-size:20px;font-weight:800;color:#0b6b46">TrustVault</td></tr>
<tr><td style="padding:8px 32px 0;font-size:22px;font-weight:700">${title}</td></tr>
<tr><td style="padding:10px 32px 0;font-size:15px;line-height:1.5;color:#44524b">Hi ${esc(name || 'there')}, ${lead}</td></tr>
<tr><td align="center" style="padding:24px 32px"><div style="display:inline-block;padding:14px 28px;border-radius:12px;background:#e3f6ea;font-size:34px;font-weight:800;letter-spacing:10px;color:#085a3a">${esc(code)}</div></td></tr>
<tr><td style="padding:0 32px 28px;font-size:13px;line-height:1.5;color:#5b6b64">This code expires in ${minutes} minutes and works once. If you didn’t request it, you can safely ignore this email.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}

function createMailer({ apiKey, senderEmail, senderName = 'TrustVault', production = false, fetchImpl = globalThis.fetch, log = console } = {}) {
  return {
    configured: !!apiKey,
    async sendOtp({ to, name, code, purpose, minutes = 10 }) {
      if (!apiKey) {
        if (production) throw Object.assign(new Error('Email delivery is not configured'), { code: 'EMAIL_NOT_CONFIGURED' });
        log.log(`[dev email] ${purpose} code for ${to}: ${code}`); return { dev: true };
      }
      if (!senderEmail) throw Object.assign(new Error('BREVO_SENDER_EMAIL is not set'), { code: 'EMAIL_NOT_CONFIGURED' });
      const t = template({ name, code, purpose, minutes });
      const res = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: { name: senderName, email: senderEmail }, to: [{ email: to, name: name || undefined }], subject: t.subject, htmlContent: t.html, textContent: t.text }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) { const body = await res.text().catch(() => ''); log.error(`[brevo] ${res.status} ${body.slice(0, 300)}`); throw Object.assign(new Error('Email provider rejected the request'), { code: 'EMAIL_FAILED', status: res.status }); }
      return { sent: true };
    },
  };
}
module.exports = { createMailer, template };
