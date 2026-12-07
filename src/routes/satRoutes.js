const express = require('express');
const requireStudent = require('../middleware/requireStudent');
const { startAttempt, completeAttempt, getStudentAttempts } = require('../controllers/satController');

const router = express.Router();
router.use(requireStudent);
router.post('/mocks/start', startAttempt);
router.post('/mocks/complete', completeAttempt);
router.get('/mocks/student/:email', getStudentAttempts);
module.exports = router;
