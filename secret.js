/**
 * Sign-in secret. Set JWT_SECRET in the host's settings. If it is missing (or
 * left on the old sample value, which anyone could read in the code), make a
 * strong one and keep it on the data disk so sign-ins survive a restart.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const cur = process.env.JWT_SECRET || '';
if (cur.length < 16 || cur === 'change-me-in-production') {
  const dir = process.env.DATA_DIR || __dirname;
  const file = path.join(dir, '.jwt-secret');
  let s = '';
  try { s = fs.readFileSync(file, 'utf8').trim(); } catch (e) { /* first run */ }
  if (s.length < 32) {
    s = crypto.randomBytes(48).toString('hex');
    try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, s, { mode: 0o600 }); }
    catch (e) { console.log('  Could not save the sign-in secret, everyone signs in again after a restart: ' + e.message); }
  }
  process.env.JWT_SECRET = s;
  console.log('  JWT_SECRET is not set, or is too short. Using a private one kept on the data disk.');
}
