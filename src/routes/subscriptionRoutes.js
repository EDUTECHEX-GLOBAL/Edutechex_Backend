const express = require('express');
const requireStudent = require('../middleware/requireStudent');
const { getSubscription, createOrder, verifyPayment, checkPaperAccess, requestPaymentOtp, verifyPaymentOtp } = require('../controllers/subscriptionController');

const router = express.Router();
router.use(requireStudent);
router.get('/subscription', getSubscription);
router.get('/access/:testId', checkPaperAccess);
router.post('/create-order', createOrder);
router.post('/request-otp', requestPaymentOtp);
router.post('/verify-otp', verifyPaymentOtp);
router.post('/verify-payment', verifyPayment);
module.exports = router;
