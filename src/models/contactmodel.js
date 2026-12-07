const mongoose = require('mongoose');

const contactSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters long'],
      maxlength: [50, 'Name cannot exceed 50 characters'],
      validate: {
        validator: function (v) {
          return /^[A-Za-z\s'-]{2,50}$/.test(v) && !/\d/.test(v);
        },
        message: 'Name can only contain letters and spaces (no numbers).',
      },
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      trim: true,
      lowercase: true,
      match: [/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/, 'Please provide a valid email address (e.g. name@gmail.com)'],
    },
    phone: {
      type: String,
      required: [true, 'Phone number is required'],
      trim: true,
      validate: {
        validator: function (v) {
          return /^\d{10}$/.test(v);
        },
        message: 'Phone number must contain exactly 10 digits.',
      },
    },
    message: {
      type: String,
      required: [true, 'Message is required'],
      trim: true,
      minlength: [5, 'Message must be at least 5 characters long'],
      maxlength: [3000, 'Message cannot exceed 3000 characters'],
      validate: {
        validator: function (v) {
          return /[a-zA-Z]/.test(v) && /^[A-Za-z0-9\s.,!?'-]+$/.test(v);
        },
        message: 'Message must contain readable text and may use only basic punctuation.',
      },
    },
    status: {
      type: String,
      enum: ['unread', 'read', 'responded'],
      default: 'unread',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Contact', contactSchema);
