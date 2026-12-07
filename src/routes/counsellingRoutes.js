const express = require('express');
const { listAvailable, listSlots, bookSlot, myBookings, cancelBooking } = require('../controllers/counsellingController');
const requireStudent = require('../middleware/requireStudent');
const { calendarStatus, startCalendarConnect } = require('../controllers/googleCalendarController');

const router = express.Router();

router.get('/available', listAvailable);               // legacy, public
router.get('/slots', requireStudent, listSlots);       // GET /slots?date=YYYY-MM-DD
router.post('/book', requireStudent, bookSlot);        // POST /book
router.get('/mybookings', requireStudent, myBookings);
router.get('/my-bookings', requireStudent, myBookings); // dashboard-compatible spelling
router.get('/google/status', requireStudent, calendarStatus);
router.post('/google/connect', requireStudent, startCalendarConnect);
router.delete('/:id', requireStudent, cancelBooking);

module.exports = router;
