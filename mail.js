// Email through any SMTP account (Gmail app password, SendGrid, Postmark...).
// With SMTP not set, mail is skipped and logged, and the app still works.
const nodemailer = require('nodemailer');
const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;
const tx = SMTP_HOST ? nodemailer.createTransport({ host: SMTP_HOST, port: +(SMTP_PORT || 587), secure: +(SMTP_PORT || 587) === 465,
  auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined }) : null;
module.exports = {
  ready: () => !!tx,
  send(to, subject, text) {
    if (!to) return;
    if (!tx) { console.log(`  [mail skipped, no SMTP] to ${to}: ${subject}`); return; }
    tx.sendMail({ from: MAIL_FROM || SMTP_USER, to, subject, text }).catch(e => console.log('  mail failed: ' + e.message));
  }
};
