// backend/src/controllers/counsellingController.js
const Counselling = require('../models/Counselling');
const User = require('../models/User');
const SatSubscription = require('../models/SatSubscription');
const { sendCounsellingBookingConfirmation } = require('../services/emailService');
const {
  DAY_SLOTS,
  istDate,
  isValidDateStr,
  todayIST,
  lastDayIST,
  toISTTime,
  toISTDate,
  listDaySlots,
  isRangeFree,
  hasGoogleCredentials,
  createEvent,
  deleteEvent,
} = require('../services/googleCalendar');

const FREE_LIMIT = 1; // the first mock paper includes one free counselling booking
const PAID_AMOUNT = 999;
const DAY_MS = 24 * 60 * 60 * 1000;

// Shape sent to the frontend
const toBooking = (b) => ({
  id: b._id,
  mockTestId: b.mockTestId,
  bookingDate: toISTDate(b.startTime),
  startTime: toISTTime(b.startTime),
  endTime: toISTTime(b.endTime),
  status: b.status,
  counsellingType: b.counsellingType,
  amount: b.amount,
  paymentStatus: b.paymentStatus,
  meetingLink: b.meetLink || '',
});

// Identify the student from the login token (set by requireStudent), never from the body
async function resolveStudent(req) {
  const u = req.user || req.student || {};
  const id = u.id || u._id || u.userId;
  let email = u.email;
  let name = u.name;
  if (id && (!email || !name)) {
    const doc = await User.findById(id).select('email name').lean();
    email = email || doc?.email;
    name = name || doc?.name;
  }
  return { id, email: email ? String(email).trim().toLowerCase() : '', name: name || '' };
}

/** Legacy: raw DB slots with status "available". */
async function listAvailable(req, res, next) {
  try {
    const slots = await Counselling.find({ status: 'available' }).lean();
    res.json({ success: true, slots });
  } catch (err) {
    next(err);
  }
}

/** GET /slots?date=YYYY-MM-DD -> { success, slots: [{startTime, endTime, available}] } */
async function listSlots(req, res, next) {
  try {
    const { date } = req.query;
    if (!isValidDateStr(date)) {
      return res.status(400).json({ success: false, message: 'A valid date (YYYY-MM-DD) is required.' });
    }
    if (date < todayIST() || date > lastDayIST()) {
      return res.status(400).json({ success: false, message: 'Date is outside the bookable range.' });
    }

    const dayStart = istDate(date, '00:00');
    const booked = await Counselling.find({
      status: 'booked',
      startTime: { $gte: dayStart, $lt: new Date(dayStart.getTime() + DAY_MS) },
    })
      .select('startTime endTime')
      .lean();

    let slots;
    try {
      slots = await listDaySlots(date, booked.map((b) => ({ start: b.startTime, end: b.endTime })));
    } catch (err) {
      console.error('Google Calendar availability error:', err.message);
      return res.status(502).json({ success: false, message: 'Could not read Google Calendar.' });
    }
    res.json({ success: true, date, slots });
  } catch (err) {
    next(err);
  }
}

/** POST /book  body: { mockTestId, bookingDate, startTime, endTime } */
async function bookSlot(req, res, next) {
  let reserved = null;
  try {
    const { mockTestId, bookingDate, startTime, endTime } = req.body || {};
    if (!mockTestId || !bookingDate || !startTime || !endTime) {
      return res.status(400).json({ success: false, message: 'mockTestId, bookingDate, startTime and endTime are required.' });
    }
    if (!isValidDateStr(bookingDate) || bookingDate < todayIST() || bookingDate > lastDayIST()) {
      return res.status(400).json({ success: false, message: 'Invalid booking date.' });
    }
    // Must be one of the real slots (blocks tampered times and the lunch break)
    if (!DAY_SLOTS.some((s) => s.startTime === startTime && s.endTime === endTime)) {
      return res.status(400).json({ success: false, message: 'Invalid time slot.' });
    }
    const start = istDate(bookingDate, startTime);
    const end = istDate(bookingDate, endTime);
    if (start.getTime() <= Date.now()) {
      return res.status(400).json({ success: false, message: 'That time has already passed.' });
    }

    const student = await resolveStudent(req);
    if (!student.id || !student.email) {
      return res.status(401).json({ success: false, message: 'Please sign in again.' });
    }

    if (!(await hasGoogleCredentials())) {
      return res.status(503).json({
        success: false,
        message: 'Google Calendar is not connected yet. Ask the super-admin to finish the Calendar authorization before booking.',
      });
    }

    const mockId = String(mockTestId).padStart(2, '0');
    const already = await Counselling.findOne({ studentId: student.id, mockTestId: mockId, status: 'booked' }).lean();
    if (already) {
      return res.status(400).json({ success: false, message: 'You already have a session booked for this mock test.' });
    }

    // Plan benefits and prices are decided on the server, not by the client.
    const hasCounsellingPlan = await SatSubscription.exists({
      studentId: student.id,
      status: 'active',
      expiresAt: { $gt: new Date() },
      includesCounselling: true,
    });
    const isFree = (Number(mockId) > 0 && Number(mockId) <= FREE_LIMIT) || Boolean(hasCounsellingPlan);

    // 1) Reserve the slot (unique index rejects a concurrent double booking)
    try {
      reserved = await Counselling.create({
        studentId: student.id,
        studentEmail: student.email,
        mockTestId: mockId,
        startTime: start,
        endTime: end,
        status: 'booked',
        counsellingType: isFree ? 'free' : 'paid',
        amount: isFree ? 0 : PAID_AMOUNT,
        paymentStatus: isFree ? 'not_required' : 'pending', // TODO: connect payment gateway
      });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ success: false, message: 'That slot was just taken. Please pick another.' });
      }
      throw err;
    }

    // 2) Make sure Google Calendar is still free, then create the event + Meet link
    if (!(await isRangeFree(start, end))) {
      await Counselling.deleteOne({ _id: reserved._id });
      return res.status(409).json({ success: false, message: 'That slot is no longer available.' });
    }

    const event = await createEvent({
      student: { email: student.email, name: student.name },
      start,
      end,
      summary: `SAT counselling: ${student.name || student.email} (Mock ${mockId})`,
      description: `${isFree ? 'Included' : 'Paid'} counselling session for SAT Mock ${mockId}.`,
    });

    if (!event.eventId || !event.meetLink) {
      if (event.eventId) await deleteEvent(event.eventId).catch(() => {});
      await Counselling.deleteOne({ _id: reserved._id });
      reserved = null;
      return res.status(502).json({
        success: false,
        message: 'Google Calendar did not create a Meet link, so the booking was not confirmed. Please try again or contact the administrator.',
      });
    }

    reserved.googleEventId = event.eventId;
    reserved.meetLink = event.meetLink || '';
    await reserved.save();

    let emailSent = true;
    try {
      await sendCounsellingBookingConfirmation({
        email: student.email,
        name: student.name,
        mockTestId: mockId,
        bookingDate: toISTDate(start),
        startTime: toISTTime(start),
        endTime: toISTTime(end),
        meetLink: reserved.meetLink,
      });
    } catch (emailError) {
      emailSent = false;
      console.error('Counselling booking email error:', emailError.message);
    }

    res.status(201).json({
      success: true,
      message: emailSent
        ? 'Session booked.'
        : 'Session booked, but we could not send the confirmation email. Your Meet link is available in your bookings.',
      emailSent,
      booking: toBooking(reserved),
    });
  } catch (err) {
    // Roll back the reservation if the calendar step failed
    if (reserved && !reserved.googleEventId) {
      await Counselling.deleteOne({ _id: reserved._id }).catch(() => {});
    }
    next(err);
  }
}

/** GET /mybookings */
async function myBookings(req, res, next) {
  try {
    const student = await resolveStudent(req);
    const rows = await Counselling.find({ studentId: student.id }).sort({ startTime: -1 }).lean();
    res.json({ success: true, bookings: rows.map(toBooking) });
  } catch (err) {
    next(err);
  }
}

/** DELETE /:id  (cancel own booking, frees the slot and removes the calendar event) */
async function cancelBooking(req, res, next) {
  try {
    const student = await resolveStudent(req);
    const booking = await Counselling.findOne({ _id: req.params.id, studentId: student.id, status: 'booked' });
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });
    if (booking.googleEventId) await deleteEvent(booking.googleEventId).catch((e) => console.error('deleteEvent:', e.message));
    booking.status = 'canceled';
    await booking.save();
    res.json({ success: true, message: 'Booking canceled.' });
  } catch (err) {
    next(err);
  }
}

module.exports = { listAvailable, listSlots, bookSlot, myBookings, cancelBooking };
