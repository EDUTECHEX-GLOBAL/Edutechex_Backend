const jwt = require('jsonwebtoken');
const GoogleCalendarCredential = require('../models/GoogleCalendarCredential');
const { createOAuthClient, getRedirectUri, saveRefreshToken } = require('../services/googleOAuth');
const Counselling = require('../models/counselling');
const User = require('../models/User');
const { createEvent, deleteEvent, toISTDate, toISTTime } = require('../services/googleCalendar');
const { sendCounsellingBookingConfirmation } = require('../services/emailService');
const { isSuperAdminEmail } = require('../services/adminAccess');

const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/calendar'];

function isCalendarEnabled() {
  return String(process.env.GOOGLE_MEET_ENABLED || '').toLowerCase() === 'true';
}

function googleConnectEmail() {
  return String(process.env.GOOGLE_CONNECT_EMAIL || '').trim().toLowerCase();
}

async function calendarStatus(req, res, next) {
  try {
    const credential = await GoogleCalendarCredential.findOne({ key: 'shared' })
      .select('connectedBy connectedAt')
      .lean();
    const credentialExists = Boolean(process.env.GOOGLE_REFRESH_TOKEN || credential);
    const configured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
    const isSuperAdmin = isSuperAdminEmail(req.user?.email);
    const status = {
      success: true,
      enabled: isCalendarEnabled(),
      connected: configured && credentialExists,
      canConnect: configured && isCalendarEnabled() && isSuperAdmin,
      isSuperAdmin,
    };
    if (isSuperAdmin) {
      status.connectedBy = credential?.connectedBy || null;
      status.connectedAt = credential?.connectedAt || null;
    }
    res.json(status);
  } catch (error) {
    next(error);
  }
}

function startCalendarConnect(req, res, next) {
  try {
    if (!isCalendarEnabled()) {
      return res.status(503).json({ success: false, message: 'Google Meet is disabled in the server configuration.' });
    }
    if (!isSuperAdminEmail(req.user?.email)) {
      return res.status(403).json({ success: false, message: 'Super-admin access is required to connect Google Calendar.' });
    }
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      return res.status(503).json({ success: false, message: 'Google OAuth client credentials are not configured.' });
    }

    const redirectUri = getRedirectUri(req);
    const state = jwt.sign(
      { purpose: 'google-calendar-connect', flow: 'admin', sub: req.user.id, email: req.user.email },
      process.env.JWT_SECRET,
      { expiresIn: '10m' }
    );
    const url = createOAuthClient(redirectUri).generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: true,
      scope: GOOGLE_SCOPES,
      state,
    });
    return res.json({ success: true, authorizationUrl: url, url });
  } catch (error) {
    return next(error);
  }
}

function frontendResultUrl(req, result) {
  const configuredOrigin = process.env.FRONTEND_URL || process.env.CLIENT_ORIGIN || 'http://localhost:3000';
  const origin = configuredOrigin.split(',')[0].trim();
  const url = new URL('/googlecalendar', origin);
  url.searchParams.set('googleCalendar', result);
  return url.toString();
}

function htmlResult(res, statusCode, message) {
  const safeMessage = String(message).replace(/[&<>]/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;',
  })[character]);
  res.status(statusCode).type('html').send(`<!doctype html><html><head><meta charset="utf-8"><title>Google Calendar connection</title></head><body><p>${safeMessage}</p></body></html>`);
}

async function googleCalendarCallback(req, res) {
  try {
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const payload = jwt.verify(state, process.env.JWT_SECRET);
    if (payload.purpose !== 'google-calendar-connect') return res.redirect(frontendResultUrl(req, 'error'));
    const cliFlow = payload.flow === 'cli' && payload.email === googleConnectEmail();
    const adminFlow = payload.flow === 'admin' && isSuperAdminEmail(payload.email);
    if (!cliFlow && !adminFlow) return res.redirect(frontendResultUrl(req, 'error'));

    if (req.query.error || typeof req.query.code !== 'string') {
      const reason = req.query.error === 'access_denied' ? 'Google authorization was not completed.' : 'Google did not return an authorization code.';
      if (cliFlow) return htmlResult(res, 400, reason);
      return res.redirect(frontendResultUrl(req, 'error'));
    }

    const oauth = createOAuthClient(getRedirectUri(req));
    const { tokens } = await oauth.getToken(req.query.code);
    if (!tokens.refresh_token) {
      if (cliFlow) {
        return htmlResult(res, 400, 'Google did not return a refresh token. Remove EduTechEx from your Google Account permissions and run the connection command again.');
      }
      return res.redirect(`${frontendResultUrl(req, 'error')}&reason=no_refresh_token`);
    }
    await saveRefreshToken(tokens.refresh_token, payload.email);
    await attachMeetLinksToPendingBookings();
    if (cliFlow) return htmlResult(res, 200, 'Google Calendar connected. You can close this tab. Upcoming bookings without links have been synced.');
    return res.redirect(frontendResultUrl(req, 'connected'));
  } catch (error) {
    console.error('Google Calendar authorization error:', error.message);
    if (typeof req.query.state === 'string') {
      try {
        const payload = jwt.verify(req.query.state, process.env.JWT_SECRET);
        if (payload.flow === 'cli' && payload.email === googleConnectEmail()) {
          return htmlResult(res, 400, 'Google Calendar connection failed. Check the backend logs and retry the connection command.');
        }
      } catch (_) { /* expired or invalid state */ }
    }
    return res.redirect(frontendResultUrl(req, 'error'));
  }
}

async function attachMeetLinksToPendingBookings() {
  const pending = await Counselling.find({
    status: 'booked',
    startTime: { $gt: new Date() },
    googleEventId: { $in: [null, ''] },
  }).sort({ startTime: 1 }).limit(10);

  for (const booking of pending) {
    try {
      const user = booking.studentId
        ? await User.findById(booking.studentId).select('email name').lean()
        : null;
      const email = booking.studentEmail || user?.email;
      if (!email) continue;

      const event = await createEvent({
        student: { email, name: user?.name || '' },
        start: booking.startTime,
        end: booking.endTime,
        summary: `SAT counselling: ${user?.name || email} (Mock ${booking.mockTestId})`,
        description: `${booking.counsellingType || 'Free'} counselling session for SAT Mock ${booking.mockTestId}.`,
      });

      if (!event.meetLink) {
        if (event.eventId) await deleteEvent(event.eventId).catch(() => {});
        console.error(`Google Meet link was not ready for counselling booking ${booking._id}.`);
        continue;
      }

      booking.googleEventId = event.eventId;
      booking.meetLink = event.meetLink;
      await booking.save();

      try {
        await sendCounsellingBookingConfirmation({
          email,
          name: user?.name || '',
          mockTestId: booking.mockTestId,
          bookingDate: toISTDate(booking.startTime),
          startTime: toISTTime(booking.startTime),
          endTime: toISTTime(booking.endTime),
          meetLink: event.meetLink,
        });
      } catch (emailError) {
        console.error('Pending counselling Meet-link email error:', emailError.message);
      }
    } catch (error) {
      console.error(`Could not attach a Meet link to counselling booking ${booking._id}:`, error.message);
    }
  }
}

module.exports = { calendarStatus, startCalendarConnect, googleCalendarCallback };
