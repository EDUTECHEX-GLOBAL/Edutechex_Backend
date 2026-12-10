const mongoose = require('mongoose');
const SatAttempt = require('../models/SatAttempt');
const SatSubscription = require('../models/SatSubscription');
const CounsellorAccess = require('../models/CounsellorAccess');

function normalizeTestId(value) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 && number <= 150 ? String(number).padStart(2, '0') : null;
}

function serialize(attempt) {
  return {
    id: attempt.id,
    testId: attempt.testId,
    title: attempt.title,
    status: attempt.status,
    startedAt: attempt.startedAt,
    completedAt: attempt.completedAt,
    readingWritingCorrect: attempt.readingWritingCorrect,
    mathCorrect: attempt.mathCorrect,
    totalCorrect: attempt.totalCorrect,
    readingWritingScore: attempt.readingWritingScore,
    mathScore: attempt.mathScore,
    totalScore: attempt.totalScore,
    scaleScore: attempt.totalScore,
  };
}

async function startAttempt(req, res, next) {
  try {
    const testId = normalizeTestId(req.body?.testId);
    if (!testId) return res.status(400).json({ success: false, message: 'Test ID must be between 01 and 150.' });
    if (Number(testId) > 5) {
      const [hasPaidAccess, hasCounsellorAccess] = await Promise.all([
        SatSubscription.exists({ studentId: req.user.id, status: 'active', expiresAt: { $gt: new Date() }, testIds: testId }),
        CounsellorAccess.exists({ studentId: req.user.id, status: 'Redeemed' }),
      ]);
      if (!hasPaidAccess && !hasCounsellorAccess) {
        return res.status(403).json({ success: false, message: 'Purchase the SAT paper pack or unlock via counsellor access to start this mock test.' });
      }
    }
    const attempt = await SatAttempt.create({
      studentId: req.user.id,
      studentEmail: req.user.email,
      testId,
      title: `Full SAT Mock ${testId}`,
    });
    return res.status(201).json({ success: true, attemptId: attempt.id, attempt: serialize(attempt) });
  } catch (error) { return next(error); }
}

async function completeAttempt(req, res, next) {
  try {
    const { attemptId } = req.body || {};
    if (!mongoose.isValidObjectId(attemptId)) return res.status(400).json({ success: false, message: 'A valid attempt ID is required.' });
    const fields = ['readingWritingCorrect', 'mathCorrect', 'totalCorrect', 'readingWritingScore', 'mathScore', 'totalScore'];
    for (const field of fields) {
      const value = Number(req.body[field]);
      if (!Number.isInteger(value)) return res.status(400).json({ success: false, message: `Invalid ${field}.` });
      req.body[field] = value;
    }
    const { readingWritingCorrect: rw, mathCorrect: math } = req.body;
    if (rw < 0 || rw > 54 || math < 0 || math > 44 || req.body.totalCorrect !== rw + math || req.body.readingWritingScore < 200 || req.body.readingWritingScore > 800 || req.body.mathScore < 200 || req.body.mathScore > 800 || req.body.totalScore !== req.body.readingWritingScore + req.body.mathScore) {
      return res.status(400).json({ success: false, message: 'The submitted mock exam scores are inconsistent or out of range.' });
    }
    const attempt = await SatAttempt.findOneAndUpdate(
      { _id: attemptId, studentId: req.user.id },
      { $set: { ...Object.fromEntries(fields.map((field) => [field, req.body[field]])), status: 'completed', completedAt: new Date() } },
      { new: true, runValidators: true },
    );
    if (!attempt) return res.status(404).json({ success: false, message: 'This exam attempt was not found for your account.' });
    return res.json({ success: true, result: serialize(attempt) });
  } catch (error) { return next(error); }
}

async function getStudentAttempts(req, res, next) {
  try {
    if (req.params.email.toLowerCase() !== req.user.email.toLowerCase()) return res.status(403).json({ success: false, message: 'You can only view your own mock exam history.' });
    const results = await SatAttempt.find({ studentId: req.user.id, status: 'completed' }).sort({ completedAt: -1 }).limit(300).lean();
    return res.json({ success: true, results: results.map((attempt) => serialize(attempt)) });
  } catch (error) { return next(error); }
}

async function getAttemptResult(req, res, next) {
  try {
    const { attemptId } = req.params;
    if (!mongoose.isValidObjectId(attemptId)) {
      return res.status(404).json({ success: false, message: 'Result not found.' });
    }
    const attempt = await SatAttempt.findOne({ _id: attemptId, studentId: req.user.id });
    if (!attempt) {
      return res.status(404).json({ success: false, message: 'Result not found.' });
    }
    return res.json({ success: true, result: serialize(attempt) });
  } catch (error) { return next(error); }
}

async function submitAttempt(req, res, next) {
  try {
    const testId = normalizeTestId(req.body?.testId);
    if (!testId) return res.status(400).json({ success: false, message: 'Test ID must be between 01 and 150.' });
    if (Number(testId) > 5) {
      const [hasPaidAccess, hasCounsellorAccess] = await Promise.all([
        SatSubscription.exists({ studentId: req.user.id, status: 'active', expiresAt: { $gt: new Date() }, testIds: testId }),
        CounsellorAccess.exists({ studentId: req.user.id, status: 'Redeemed' }),
      ]);
      if (!hasPaidAccess && !hasCounsellorAccess) {
        return res.status(403).json({ success: false, message: 'Purchase the SAT paper pack or unlock via counsellor access to submit this mock test.' });
      }
    }

    const modules = Array.isArray(req.body?.modules) ? req.body.modules : [];
    const rwModules = modules.filter((m) => String(m?.subject || '').toLowerCase().includes('reading') || String(m?.name || '').toLowerCase().includes('reading'));
    const mathModules = modules.filter((m) => String(m?.subject || '').toLowerCase().includes('math') || String(m?.name || '').toLowerCase().includes('math'));
    const readingWritingCorrect = rwModules.reduce((sum, m) => sum + (Number(m.correct) || 0), 0);
    const mathCorrect = mathModules.reduce((sum, m) => sum + (Number(m.correct) || 0), 0);
    const totalCorrect = Number.isInteger(Number(req.body?.rawScore)) ? Number(req.body.rawScore) : readingWritingCorrect + mathCorrect;
    const readingWritingScore = Math.min(800, Math.max(200, Number(req.body?.readingWritingScore) || 200));
    const mathScore = Math.min(800, Math.max(200, Number(req.body?.mathScore) || 200));
    const totalScore = Math.min(1600, Math.max(400, Number(req.body?.scaleScore) || readingWritingScore + mathScore));

    const attempt = await SatAttempt.create({
      studentId: req.user.id,
      studentEmail: req.user.email,
      testId,
      title: `Full SAT Mock ${testId}`,
      status: 'completed',
      completedAt: new Date(),
      readingWritingCorrect,
      mathCorrect,
      totalCorrect,
      readingWritingScore,
      mathScore,
      totalScore,
    });
    return res.status(201).json({ success: true, attemptId: attempt.id, result: serialize(attempt) });
  } catch (error) { return next(error); }
}

module.exports = { startAttempt, completeAttempt, submitAttempt, getStudentAttempts, getAttemptResult };
