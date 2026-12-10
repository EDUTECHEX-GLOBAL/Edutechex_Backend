const fs = require('fs');
const nodemailer = require('nodemailer');
const path = require('path');

const EMAIL_LOGO_PATH = path.resolve(__dirname, '../../assets/edutech-logo.png');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'adityacv@edutechex.com';

function getLogoAttachments() {
  if (!fs.existsSync(EMAIL_LOGO_PATH)) return [];
  return [{
    filename: 'edutech-logo.png',
    path: EMAIL_LOGO_PATH,
    contentType: 'image/png',
    cid: 'edutechex-logo',
    contentDisposition: 'inline',
  }];
}

function sendAdminBrandedEmail({ subject, heading, intro, rows }) {
  const transporter = createTransporter();
  const from = process.env.EMAIL_FROM || process.env.BREVO_SMTP_USER;
  const textRows = rows.map(([label, value]) => `${label}: ${value}`).join('\n');
  const htmlRows = rows.map(([label, value]) => `<tr><th style="padding:8px;text-align:left;vertical-align:top">${escapeHtml(label)}</th><td style="padding:8px">${escapeHtml(value)}</td></tr>`).join('');
  return transporter.sendMail({
    from, to: ADMIN_EMAIL, subject, text: `${intro}\n\n${textRows}`,
    html: `<div style="font-family:Arial,sans-serif;color:#102c68;max-width:600px;margin:auto;padding:24px"><img src="cid:edutechex-logo" width="200" alt="EduTechEx" style="display:block;width:200px;height:auto;margin:0 0 22px;border:0"><h2>${escapeHtml(heading)}</h2><p>${escapeHtml(intro)}</p><table style="border-collapse:collapse;width:100%">${htmlRows}</table></div>`,
    attachments: getLogoAttachments(),
  });
}

async function sendContactNotification({ name, email, phone, message }) {
  return sendAdminBrandedEmail({ subject: `New website contact message from ${name}`, heading: 'New contact form submission', intro: 'Someone submitted the EduTechEx contact form.', rows: [['Name', name], ['Email', email], ['Phone', phone], ['Message', message]] });
}

async function sendSignupNotification({ name, email, countryCode, phone, parentCountryCode, parentPhone, gender, curriculum }) {
  const rows = [['Name', name], ['Email', email], ['Phone', `${countryCode} ${phone}`]];
  if (parentPhone) rows.push(['Parent Phone', `${parentCountryCode || ''} ${parentPhone}`.trim()]);
  rows.push(['Gender', gender], ['Curriculum', curriculum]);
  return sendAdminBrandedEmail({ subject: `New EduTechEx student sign-up: ${name}`, heading: 'New verified student sign-up', intro: 'A student completed email verification and created an EduTechEx account.', rows });
}

function parseSender(from) {
  const match = String(from || '').match(/^(.*)<([^>]+)>$/);
  if (match) {
    const name = match[1].trim().replace(/^["']|["']$/g, '');
    return name ? { name, email: match[2].trim() } : { email: match[2].trim() };
  }
  return { email: String(from || '').trim() };
}

function createTransporter() {
  if (process.env.BREVO_API_KEY && process.env.BREVO_API_KEY.startsWith('xkeysib-')) {
    return {
      async sendMail({ from, to, subject, html, text }) {
        const recipients = (Array.isArray(to) ? to : [to]).filter(Boolean).map((email) => ({ email: String(email).trim() }));
        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'accept': 'application/json',
            'content-type': 'application/json',
            'api-key': process.env.BREVO_API_KEY,
          },
          body: JSON.stringify({
            sender: parseSender(from),
            to: recipients,
            subject,
            htmlContent: html,
            textContent: text,
          }),
        });
        if (!response.ok) {
          const body = await response.text();
          throw new Error(`BREVO_API_ERROR_${response.status}: ${body}`);
        }
        return response.json();
      },
    };
  }

  const { BREVO_SMTP_HOST, BREVO_SMTP_PORT, BREVO_SMTP_USER, BREVO_SMTP_KEY } = process.env;
  const smtpPass = BREVO_SMTP_KEY || process.env.BREVO_API_KEY;
  if (!BREVO_SMTP_HOST || !BREVO_SMTP_PORT || !BREVO_SMTP_USER || !smtpPass) {
    throw new Error('SMTP_NOT_CONFIGURED');
  }
  const port = Number(BREVO_SMTP_PORT);
  return nodemailer.createTransport({
    host: BREVO_SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port === 587,
    family: 4,
    auth: { user: BREVO_SMTP_USER, pass: smtpPass },
  });
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function renderBrandedEmail({ title, bodyHtml }) {
  return `
    <div style="margin:0;padding:24px 12px;background:#f8fafc;font-family:'Poppins',Arial,Helvetica,sans-serif;color:#0f172a">
      <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
        <div style="padding:20px 28px;border-bottom:2px solid #0284c7;background:#ffffff">
          <img src="cid:edutechex-logo" width="160" alt="EduTechEx" style="display:block;width:160px;height:auto;border:0">
        </div>
        <div style="padding:28px 28px 24px">
          <h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#0f172a;line-height:1.3">${escapeHtml(title)}</h2>
          ${bodyHtml}
        </div>
        <div style="padding:14px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#64748b">
          EduTechEx Global &mdash; SAT Diagnostic Preparation &amp; Examination
        </div>
      </div>
    </div>
  `.trim();
}

async function sendSignupOtp({ email, name, otp }) {
  const transporter = createTransporter();
  const safeName = escapeHtml(name || 'Student');
  const safeOtp = escapeHtml(String(otp));
  const from = process.env.EMAIL_FROM || process.env.BREVO_SMTP_USER;
  await transporter.sendMail({
    from,
    to: email,
    subject: 'Your EduTechEx verification code',
    text: `Hi ${name || 'Student'}, your EduTechEx verification code is ${otp}. It expires in 10 minutes.`,
    html: renderBrandedEmail({
      title: 'Account Verification Code',
      bodyHtml: `
        <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#475569">
          Hi ${safeName}, your six-digit verification code for the EduTechEx Digital SAT Mock Examination platform is:
        </p>
        <div style="margin:0 0 18px;padding:18px 16px;background:#f0f9ff;border:1.5px dashed #7dd3fc;border-radius:10px;text-align:center">
          <span style="font-size:30px;font-weight:800;letter-spacing:8px;color:#0284c7;font-family:'Poppins',Arial,sans-serif">${safeOtp}</span>
        </div>
        <p style="margin:0;font-size:13px;line-height:1.55;color:#64748b">
          This code expires in 10 minutes. If you did not request this, you can safely ignore this email.
        </p>
      `,
    }),
    attachments: getLogoAttachments(),
  });
}

async function sendPaymentOtp({ email, name, otp }) {
  const transporter = createTransporter();
  const safeName = escapeHtml(name || 'Student');
  const safeOtp = escapeHtml(String(otp));
  const from = process.env.EMAIL_FROM || process.env.BREVO_SMTP_USER;
  await transporter.sendMail({
    from,
    to: email,
    subject: 'Your EduTechEx payment verification code',
    text: `Hi ${name || 'Student'}, your payment verification code is ${otp}. It expires in 10 minutes.`,
    html: renderBrandedEmail({
      title: 'Payment Verification Code',
      bodyHtml: `<p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#475569">Hi ${safeName}, enter this code to continue to Razorpay checkout for your SAT paper pack:</p><div style="margin:0 0 18px;padding:18px 16px;background:#f0f9ff;border:1.5px dashed #7dd3fc;border-radius:10px;text-align:center"><span style="font-size:30px;font-weight:800;letter-spacing:8px;color:#0284c7">${safeOtp}</span></div><p style="margin:0;font-size:13px;line-height:1.55;color:#64748b">This code expires in 10 minutes. If you did not request this, you can safely ignore this email.</p>`,
    }),
    attachments: getLogoAttachments(),
  });
}

async function sendCounsellingBookingConfirmation({ email, name, mockTestId, bookingDate, startTime, endTime, meetLink }) {
  const transporter = createTransporter();
  const safeName = escapeHtml(name || 'student');
  const safeMockId = escapeHtml(String(mockTestId));
  const safeDate = escapeHtml(String(bookingDate));
  const safeStart = escapeHtml(String(startTime));
  const safeEnd = escapeHtml(String(endTime));
  const from = process.env.EMAIL_FROM || process.env.BREVO_SMTP_USER;
  const meetLine = meetLink
    ? `Google Meet: ${meetLink}`
    : 'A Google Meet link is not available yet. Please contact the counselling team if you need help.';
  const htmlMeetBlock = meetLink
    ? `<div style="margin:20px 0 6px;text-align:center"><a href="${escapeHtml(meetLink)}" style="display:inline-block;padding:11px 22px;background:#0284c7;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;border-radius:8px">Join Google Meet Session</a></div>`
    : `<p style="margin:16px 0 0;font-size:13px;color:#64748b">A Google Meet link is not available yet. Please contact the counselling team if you need help.</p>`;

  await transporter.sendMail({
    from,
    to: email,
    subject: `Your SAT counselling session is booked (Mock ${mockTestId})`,
    text: `Hi ${name || 'student'}, your SAT counselling session for Mock ${mockTestId} is booked for ${bookingDate}, ${startTime}-${endTime} IST.\n\n${meetLine}`,
    html: renderBrandedEmail({
      title: 'Counselling Session Confirmed',
      bodyHtml: `
        <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#475569">
          Hi ${safeName}, your 1-on-1 SAT counselling session for <strong>Full SAT Mock ${safeMockId}</strong> is confirmed:
        </p>
        <div style="margin:0 0 18px;padding:16px 20px;background:#f0f9ff;border:1.5px dashed #7dd3fc;border-radius:10px">
          <p style="margin:0 0 6px;font-size:14px;color:#0f172a"><strong>Mock Paper:</strong> Full SAT Mock ${safeMockId}</p>
          <p style="margin:0 0 6px;font-size:14px;color:#0f172a"><strong>Date:</strong> ${safeDate}</p>
          <p style="margin:0;font-size:14px;color:#0f172a"><strong>Time:</strong> ${safeStart} &ndash; ${safeEnd} IST</p>
        </div>
        ${htmlMeetBlock}
        <p style="margin:16px 0 0;font-size:13px;line-height:1.55;color:#64748b">
          Please join 5 minutes before your scheduled slot. If you need to reschedule, you can manage your booking from the Counseling tab.
        </p>
      `,
    }),
    attachments: getLogoAttachments(),
  });
}

async function sendCounsellorAccessRequestEmail({
  counsellorEmail,
  counsellorName,
  student,
  requestDate,
  accessCode,
  expiresAt,
}) {
  const transporter = createTransporter();
  const from = process.env.EMAIL_FROM || process.env.BREVO_SMTP_USER;
  const studentPhone = `${student.countryCode || ''} ${student.phone || ''}`.trim() || 'N/A';
  const parentPhone = student.parentPhone
    ? `${student.parentCountryCode || ''} ${student.parentPhone}`.trim()
    : 'N/A';
  const formattedDate = new Date(requestDate).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const formattedExpiry = new Date(expiresAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

  const rows = [
    ['Student Name', student.name],
    ['Student Email', student.email],
    ['Student Phone Number', studentPhone],
    ['Parent Phone Number', parentPhone],
    ['Gender', student.gender || 'N/A'],
    ['Curriculum', student.curriculum || 'N/A'],
    ['Student ID', String(student.id || student._id)],
    ['Request Date', `${formattedDate} IST`],
    ['Request Type', 'Free SAT Access'],
  ];

  const textRows = rows.map(([label, value]) => `${label}: ${value}`).join('\n');
  const htmlRows = rows
    .map(([label, value]) => `<tr><th style="padding:8px 10px;text-align:left;vertical-align:top;border-bottom:1px solid #e2e8f0;color:#334155;width:42%">${escapeHtml(label)}</th><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#0f172a">${escapeHtml(String(value))}</td></tr>`)
    .join('');

  await transporter.sendMail({
    from,
    to: counsellorEmail,
    subject: 'New Student Request – Free SAT Mock Test Access',
    text: `Hello ${counsellorName || 'Counsellor'},\n\nA student has requested Free SAT Mock Test Access.\n\n${textRows}\n\nGenerated Access Code (share only if approved): ${accessCode}\nExpires At: ${formattedExpiry} IST`,
    html: renderBrandedEmail({
      title: 'New Student Request – Free SAT Mock Test Access',
      bodyHtml: `
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#475569">
          Hello ${escapeHtml(counsellorName || 'Counsellor')}, a student has submitted a request for Free SAT Mock Test Access. Please review their details below:
        </p>
        <table style="border-collapse:collapse;width:100%;margin:0 0 18px;font-size:13px">
          ${htmlRows}
        </table>
        <div style="margin:0 0 16px;padding:16px;background:#f0f9ff;border:1.5px dashed #7dd3fc;border-radius:10px;text-align:center">
          <p style="margin:0 0 6px;font-size:12px;font-weight:600;color:#0369a1;text-transform:uppercase;letter-spacing:0.6px">
            Single-Use Access Code (Share only if approved)
          </p>
          <span style="font-size:24px;font-weight:800;letter-spacing:4px;color:#0284c7;font-family:'Poppins',Arial,sans-serif">${escapeHtml(accessCode)}</span>
          <p style="margin:8px 0 0;font-size:12px;color:#64748b">Valid until ${escapeHtml(formattedExpiry)} IST</p>
        </div>
        <p style="margin:0;font-size:13px;line-height:1.55;color:#64748b">
          To approve, forward this access code to the student. To decline, simply do not share the code.
        </p>
      `,
    }),
    attachments: getLogoAttachments(),
  });
}

module.exports = { sendSignupOtp, sendPaymentOtp, sendCounsellingBookingConfirmation, sendContactNotification, sendSignupNotification, sendCounsellorAccessRequestEmail };
