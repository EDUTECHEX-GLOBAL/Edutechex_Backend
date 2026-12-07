const express = require('express');
const requireStudent = require('../middleware/requireStudent');
const { calendarStatus, startCalendarConnect } = require('../controllers/googleCalendarController');

const router = express.Router();

router.get('/status', requireStudent, calendarStatus);
router.get('/authorize', requireStudent, startCalendarConnect);

module.exports = router;
