// backend/src/services/googleCalendar.js
// Google Calendar integration for counselling. All times are IST (+05:30).
// Working hours MUST match the constants at the top of GoogleCalendar.jsx.

const { getCalendarClient, hasGoogleCredentials } = require('./googleOAuth');

const TZ_OFFSET = '+05:30';
const TZ_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const DAY_START = '10:00';
const DAY_END = '18:30';
const SLOT_MINUTES = 30;
const BREAK_START = '13:30';
const BREAK_END = '14:30';
const MAX_DAYS_AHEAD = 30;

const pad = (n) => String(n).padStart(2, '0');
const toMinutes = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
const toHHMM = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

// "2026-11-26" + "10:30" -> Date (absolute instant, interpreted as IST)
const istDate = (dateStr, hhmm) => new Date(`${dateStr}T${hhmm}:00${TZ_OFFSET}`);
const isValidDateStr = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(istDate(s, '00:00').getTime());

// Today (and the last bookable day) as IST date strings
const todayIST = () => new Date(Date.now() + TZ_OFFSET_MS).toISOString().slice(0, 10);
const lastDayIST = () => new Date(Date.now() + TZ_OFFSET_MS + MAX_DAYS_AHEAD * DAY_MS).toISOString().slice(0, 10);

// Convert a Date to IST "HH:MM"
const toISTTime = (d) => new Date(d.getTime() + TZ_OFFSET_MS).toISOString().slice(11, 16);
const toISTDate = (d) => new Date(d.getTime() + TZ_OFFSET_MS).toISOString().slice(0, 10);

function buildDaySlots() {
  const out = [];
  for (let s = toMinutes(DAY_START); s + SLOT_MINUTES <= toMinutes(DAY_END); s += SLOT_MINUTES) {
    const e = s + SLOT_MINUTES;
    if (s < toMinutes(BREAK_END) && e > toMinutes(BREAK_START)) continue;
    out.push({ startTime: toHHMM(s), endTime: toHHMM(e) });
  }
  return out;
}
const DAY_SLOTS = buildDaySlots();

const calendarId = () => process.env.GOOGLE_CALENDAR_ID || 'primary';
const timeZone = () => process.env.BOOKING_TIME_ZONE || 'Asia/Kolkata';

/** Busy ranges between two instants, from Google Calendar (freebusy handles all-day events too). */
async function getBusyRanges(timeMin, timeMax) {
  if (!(await hasGoogleCredentials())) return [];
  const calendar = await getCalendarClient();
  const res = await calendar.freebusy.query({
    requestBody: {
      timeMin: timeMin.toISOString(),
      timeMax: timeMax.toISOString(),
      timeZone: timeZone(),
      items: [{ id: calendarId() }],
    },
  });
  const cal = Object.values(res.data.calendars || {})[0];
  if (cal?.errors?.length) {
    throw new Error(`Google Calendar freebusy error: ${cal.errors[0].reason}`);
  }
  return (cal?.busy || []).map((b) => ({ start: new Date(b.start), end: new Date(b.end) }));
}

/** Slots for one IST day, each marked available/unavailable. extraBusy = DB bookings. */
async function listDaySlots(dateStr, extraBusy = []) {
  const dayStart = istDate(dateStr, '00:00');
  const dayEnd = new Date(dayStart.getTime() + DAY_MS);
  const busy = [...(await getBusyRanges(dayStart, dayEnd)), ...extraBusy];
  const now = Date.now();

  return DAY_SLOTS.map((s) => {
    const start = istDate(dateStr, s.startTime);
    const end = istDate(dateStr, s.endTime);
    const overlaps = busy.some((b) => b.start < end && b.end > start);
    return { ...s, available: start.getTime() > now && !overlaps };
  });
}

/** True when nothing on the calendar overlaps [start, end). */
async function isRangeFree(start, end) {
  if (!(await hasGoogleCredentials())) return true;
  const busy = await getBusyRanges(start, end);
  return !busy.some((b) => b.start < end && b.end > start);
}

/** Create a calendar event with a Google Meet link. */
async function createEvent({ student, start, end, summary, description }) {
  if (!(await hasGoogleCredentials())) return { eventId: null, meetLink: null, calendarConnected: false };
  const calendar = await getCalendarClient();
  const res = await calendar.events.insert({
    calendarId: calendarId(),
    conferenceDataVersion: 1,
    sendUpdates: 'all',
    requestBody: {
      summary,
      description,
      start: { dateTime: start.toISOString(), timeZone: timeZone() },
      end: { dateTime: end.toISOString(), timeZone: timeZone() },
      attendees: [{ email: student.email }],
      conferenceData: {
        createRequest: {
          requestId: `counselling-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          conferenceSolutionKey: { type: 'hangoutsMeet' },
        },
      },
      reminders: { useDefault: true },
    },
  });

  let data = res.data;
  const getMeetLink = (event) => event?.hangoutLink
    || event?.conferenceData?.entryPoints?.find((entry) => entry.entryPointType === 'video')?.uri
    || null;
  let meetLink = getMeetLink(data);

  // Google can finish creating conference data shortly after inserting the event.
  for (let attempt = 0; !meetLink && data.id && attempt < 12; attempt += 1) {
    const conferenceStatus = data.conferenceData?.createRequest?.status?.statusCode;
    if (conferenceStatus === 'failure') break;
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const refreshed = await calendar.events.get({ calendarId: calendarId(), eventId: data.id });
    data = refreshed.data;
    meetLink = getMeetLink(data);
  }
  return { eventId: data.id, meetLink, calendarConnected: true };
}

async function deleteEvent(eventId) {
  const calendar = await getCalendarClient();
  await calendar.events.delete({ calendarId: calendarId(), eventId, sendUpdates: 'all' });
}

module.exports = {
  DAY_SLOTS,
  istDate,
  isValidDateStr,
  todayIST,
  lastDayIST,
  toISTTime,
  toISTDate,
  hasGoogleCredentials,
  listDaySlots,
  isRangeFree,
  createEvent,
  deleteEvent,
};
