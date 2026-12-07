const Contact = require('../models/contactmodel');
const { sendContactNotification } = require('../services/emailService');

const NAME_REGEX = /^[A-Za-z\s'-]{2,50}$/;
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const PHONE_REGEX = /^\d{10}$/;
const MESSAGE_REGEX = /^[A-Za-z0-9\s.,!?'-]+$/;

async function submitContactMessage(req, res, next) {
  try {
    const { name, email, phone, message } = req.body || {};

    const trimmedName = String(name || '').trim();
    const trimmedEmail = String(email || '').trim().toLowerCase();
    const trimmedPhone = String(phone || '').trim();
    const trimmedMessage = String(message || '').trim();

    // 1. Name validation (no numbers allowed, only letters and spaces)
    if (!trimmedName || trimmedName.length < 2) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid name (at least 2 letters).',
      });
    }
    if (/\d/.test(trimmedName) || !NAME_REGEX.test(trimmedName)) {
      return res.status(400).json({
        success: false,
        message: 'Name cannot contain numbers or special characters. Please use letters only.',
      });
    }

    // 2. Email validation (must be valid pattern with @ and domain like .com)
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address (e.g. name@gmail.com).',
      });
    }

    // 3. Phone number validation (exactly 10 digits)
    if (!trimmedPhone) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a phone number.',
      });
    }
    if (!PHONE_REGEX.test(trimmedPhone)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid phone number with exactly 10 digits.',
      });
    }

    // 4. Message validation (must contain readable words, min 5 chars)
    if (!trimmedMessage || trimmedMessage.length < 5) {
      return res.status(400).json({
        success: false,
        message: 'Message must be at least 5 characters long.',
      });
    }
    if (!/[a-zA-Z]/.test(trimmedMessage)) {
      return res.status(400).json({
        success: false,
        message: 'Message must contain actual words, not only numbers or symbols.',
      });
    }
    if (!MESSAGE_REGEX.test(trimmedMessage)) {
      return res.status(400).json({
        success: false,
        message: 'Message can use letters, numbers, spaces, and basic punctuation only.',
      });
    }

    await sendContactNotification({ name: trimmedName, email: trimmedEmail, phone: trimmedPhone, message: trimmedMessage });

    const contactEntry = await Contact.create({
      name: trimmedName,
      email: trimmedEmail,
      phone: trimmedPhone,
      message: trimmedMessage,
    });

    return res.status(201).json({
      success: true,
      message: 'Thank you! Your message has been sent successfully.',
      id: contactEntry._id,
    });
  } catch (error) {
    return next(error);
  }
}

async function getAllMessages(req, res, next) {
  try {
    const messages = await Contact.find().sort({ createdAt: -1 }).limit(100);
    return res.json({ success: true, count: messages.length, data: messages });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  submitContactMessage,
  getAllMessages,
};
