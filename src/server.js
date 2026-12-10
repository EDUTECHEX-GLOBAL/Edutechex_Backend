const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const cors = require('cors');
const express = require('express');
const mongoose = require('mongoose');
const authRoutes = require('./routes/authRoutes');
const satRoutes = require('./routes/satRoutes');
const subscriptionRoutes = require('./routes/subscriptionRoutes');
const contactRoutes = require('./routes/contactroutes');
const counsellingRoutes = require('./routes/counsellingRoutes');
const counsellorAccessRoutes = require('./routes/counsellorAccessRoutes');
const { listCounsellors } = require('./controllers/counsellorAccessController');
const googleCalendarOAuthRoutes = require('./routes/googleCalendarOAuthRoutes');
const { googleCalendarCallback } = require('./controllers/googleCalendarController');

const app = express();
const port = Number(process.env.PORT) || 5000;
const allowedOrigins = (process.env.CLIENT_ORIGIN || process.env.FRONTEND_URL || 'http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);
const isDevLocalOrigin = (origin) =>
  process.env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);

app.use(cors({
  origin(origin, callback) {
    const normalized = origin ? origin.replace(/\/+$/, '') : '';
    if (!origin || allowedOrigins.includes(normalized) || isDevLocalOrigin(normalized)) {
      return callback(null, true);
    }
    return callback(new Error('Origin is not allowed by CORS.'));
  },
}));
app.use(express.json({ limit: '20kb' }));

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', authRoutes);
app.use('/api/sat', satRoutes);
app.use('/api/pay', subscriptionRoutes);
app.use('/api/contact', contactRoutes);

// Counselling: the frontend uses "counseling" (one l); keep the old spelling working too
app.use('/api/counseling', counsellingRoutes);
app.use('/api/counselling', counsellingRoutes);
app.get('/api/counsellors', listCounsellors);
app.use('/api/counsellor-access', counsellorAccessRoutes);
app.use('/api/calendar/oauth', googleCalendarOAuthRoutes);

const googleCallbackSetting = process.env.GOOGLE_REDIRECT_PATH || '/api/calendar/oauth/callback';
const googleCallbackPath = /^https?:\/\//i.test(googleCallbackSetting)
  ? new URL(googleCallbackSetting).pathname
  : (googleCallbackSetting.startsWith('/') ? googleCallbackSetting : `/${googleCallbackSetting}`);
app.get(googleCallbackPath, googleCalendarCallback);

// Unknown API route -> JSON 404 (shows the exact URL that was not found)
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, message: `Cannot ${req.method} ${req.originalUrl}` });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({
    success: false,
    message: 'An unexpected server error occurred.',
    ...(process.env.NODE_ENV !== 'production' && { detail: err.message }),
  });
});

async function start() {
  const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!mongoUri) throw new Error('Set MONGO_URI or MONGODB_URI in backend/.env');
  if (!process.env.JWT_SECRET) throw new Error('Set JWT_SECRET in backend/.env');
  await mongoose.connect(mongoUri);
  app.listen(port, () => console.log(`EduTechEx API listening on port ${port}`));
}

start().catch((error) => {
  console.error('Unable to start API:', error.message);
  process.exit(1);
});
