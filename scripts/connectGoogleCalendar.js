const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const jwt = require('jsonwebtoken');
const { createOAuthClient } = require('../src/services/googleOAuth');

const calendarScope = 'https://www.googleapis.com/auth/calendar';

function main() {
  const email = String(process.env.GOOGLE_CONNECT_EMAIL || '').trim().toLowerCase();
  if (!email) throw new Error('GOOGLE_CONNECT_EMAIL is required for the one-time connection flow.');
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is required to sign the one-time OAuth state.');

  const callbackSetting = process.env.GOOGLE_REDIRECT_PATH || '/api/calendar/oauth/callback';
  const callbackUrl = /^https?:\/\//i.test(callbackSetting)
    ? callbackSetting
    : `${process.env.GOOGLE_REDIRECT_ORIGIN || `http://localhost:${Number(process.env.PORT) || 5000}`}${callbackSetting.startsWith('/') ? callbackSetting : `/${callbackSetting}`}`;

  const state = jwt.sign(
    { purpose: 'google-calendar-connect', flow: 'cli', email },
    process.env.JWT_SECRET,
    { expiresIn: '10m' }
  );
  const authorizationUrl = createOAuthClient(callbackUrl).generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: true,
    scope: [calendarScope],
    state,
  });

  process.stdout.write(`Open this URL in a browser and authorize the configured Google account:\n${authorizationUrl}\n\n`);
  process.stdout.write(`Google OAuth redirect URI: ${callbackUrl}\n`);
  process.stdout.write('Keep the backend running until the browser confirms the connection.\n');
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
