const express = require('express');
const requireStudent = require('../middleware/requireStudent');
const { startAttempt, completeAttempt, getStudentAttempts, getAttemptResult } = require('../controllers/satController');

const router = express.Router();
router.use(requireStudent);
router.post('/mocks/start', startAttempt);
router.post('/mocks/complete', completeAttempt);
router.get('/mocks/student/:email', getStudentAttempts);
router.get('/mocks/result/:attemptId', getAttemptResult);
module.exports = router;
