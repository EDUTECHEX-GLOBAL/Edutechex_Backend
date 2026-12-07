// Google Calendar authorization and encrypted refresh-token storage.
const crypto = require('crypto');
const { google } = require('googleapis');
const GoogleCalendarCredential = require('../models/GoogleCalendarCredential');

function credentialsConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function getRedirectUri(req) {
  const configuredPath = process.env.GOOGLE_REDIRECT_PATH || '/api/calendar/oauth/callback';
  if (/^https?:\/\//i.test(configuredPath)) return configuredPath;
  const path = configuredPath.startsWith('/') ? configuredPath : `/${configuredPath}`;
  return `${req.protocol}://${req.get('host')}${path}`;
}

function createOAuthClient(redirectUri) {
  if (!credentialsConfigured()) {
    throw new Error('Google Calendar OAuth client ID and secret are not configured.');
  }
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    redirectUri
  );
}

function encryptionKey() {
  const secret = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  if (!secret) throw new Error('GOOGLE_TOKEN_ENCRYPTION_KEY is not configured.');
  return crypto.createHash('sha256').update(secret).digest();
}

function encryptToken(token) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return {
    encryptedRefreshToken: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
}

function decryptToken(record) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(record.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(record.authTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(record.encryptedRefreshToken, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

async function getRefreshToken() {
  if (process.env.GOOGLE_REFRESH_TOKEN) return process.env.GOOGLE_REFRESH_TOKEN;
  const record = await GoogleCalendarCredential.findOne({ key: 'shared' }).lean();
  return record ? decryptToken(record) : '';
}

async function hasGoogleCredentials() {
  if (!credentialsConfigured()) return false;
  if (process.env.GOOGLE_REFRESH_TOKEN) return true;
  return Boolean(await GoogleCalendarCredential.exists({ key: 'shared' }));
}

async function saveRefreshToken(token, connectedBy = '') {
  const encrypted = {
    ...encryptToken(token),
    connectedBy: String(connectedBy || '').trim().toLowerCase(),
    connectedAt: new Date(),
  };
  await GoogleCalendarCredential.findOneAndUpdate(
    { key: 'shared' },
    { $set: encrypted },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

async function getCalendarClient() {
  const refreshToken = await getRefreshToken();
  if (!refreshToken) throw new Error('Google Calendar is not connected.');
  const auth = createOAuthClient();
  auth.setCredentials({ refresh_token: refreshToken });
  return google.calendar({ version: 'v3', auth });
}

module.exports = {
  createOAuthClient,
  getCalendarClient,
  hasGoogleCredentials,
  getRedirectUri,
  saveRefreshToken,
};
