'use strict';
const path = require('node:path');
const { createApp } = require('./app');
const { createMailer } = require('./mailer');
const { server } = createApp({
  dataDir: process.env.DATA_DIR || path.join(__dirname, '..', 'data'),
  adminEmails: (process.env.ADMIN_EMAILS || '').split(','),
  trustProxy: process.env.TRUST_PROXY === '1',
  secureCookie: process.env.NODE_ENV === 'production',
  requireEmailOtp: ['1', 'true', 'on'].includes(String(process.env.REQUIRE_EMAIL_OTP).toLowerCase()),
  registerLimit: Number(process.env.REGISTER_LIMIT) || 30,
  mailer: createMailer({ apiKey: process.env.BREVO_API_KEY, senderEmail: process.env.BREVO_SENDER_EMAIL, senderName: process.env.BREVO_SENDER_NAME || 'TrustVault', production: process.env.NODE_ENV === 'production' }),
});
const port = Number(process.env.PORT) || 3000;
server.listen(port, () => console.log(`TrustVault listening on :${port}`));
