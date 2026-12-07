const express = require('express');
const router = express.Router();
const { submitContactMessage, getAllMessages } = require('../controllers/contactcontroller');

// POST /api/contact - submit message
router.post('/', submitContactMessage);

// GET /api/contact - fetch messages (admin/support)
router.get('/', getAllMessages);

module.exports = router;
