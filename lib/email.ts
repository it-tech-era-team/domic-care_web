import nodemailer from "nodemailer";
import path from "path";
import fs from "fs";
import { buildAppFirstEmailLink } from "./deep-links";

const SMTP_HOST = process.env.SMTP_HOST || "smtp.hostinger.com";
const SMTP_PORT = Number(process.env.SMTP_PORT || 465);
const SMTP_SECURE = process.env.SMTP_SECURE === "true" || SMTP_PORT === 465;
const SMTP_USER = process.env.SMTP_USER || "";
const SMTP_PASS = process.env.SMTP_PASS || "";
const RAW_SMTP_FROM = (process.env.SMTP_FROM || "").trim();
const SMTP_FROM_EMAIL = RAW_SMTP_FROM.includes("<")
  ? (RAW_SMTP_FROM.match(/<([^>]+)>/)?.[1] || SMTP_USER || "support@domiccare.com")
  : (RAW_SMTP_FROM || SMTP_USER || "support@domiccare.com");
const SMTP_FROM_NAME = RAW_SMTP_FROM.includes("<")
  ? (RAW_SMTP_FROM.split("<")[0].replace(/["']/g, "").trim() || "DomicCare Support")
  : "DomicCare Support";
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://domiccare.com";

/**
 * Creates or retrieves the Nodemailer transporter.
 * If SMTP credentials are not yet configured, returns null to trigger safe preview mode.
 */
function getTransporter() {
  if (!SMTP_USER || !SMTP_PASS) {
    return null;
  }

  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_SECURE,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
    tls: {
      rejectUnauthorized: false,
    },
  });
}

/**
 * Resolves the logo file path for CID embedding so images display 100% reliably in Gmail/Outlook
 * without requiring external hosting or breaking on localhost.
 */
function getLogoAttachment(): { filename: string; path: string; cid: string } | null {
  const possiblePaths = [
    path.join(process.cwd(), "public", "domic_care_logo_without_text-removebg-preview.png"),
    path.join(process.cwd(), "web", "domic-care_web", "public", "domic_care_logo_without_text-removebg-preview.png"),
  ];

  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      return {
        filename: "domiccare-logo.png",
        path: p,
        cid: "domiccare_logo",
      };
    }
  }
  return null;
}

/**
 * Shared Email Shell with the redesigned compact white header, 4px top gradient stripe,
 * and high-contrast DomicCare logo.
 */
function renderEmailShell({
  badgeText,
  badgeBg = "#eff6ff",
  badgeColor = "#1d4ed8",
  badgeBorder = "none",
  contentHtml,
}: {
  badgeText: string;
  badgeBg?: string;
  badgeColor?: string;
  badgeBorder?: string;
  contentHtml: string;
}) {
  const hasLocalAttachment = !!getLogoAttachment();
  const logoSrc = hasLocalAttachment ? "cid:domiccare_logo" : `${APP_URL}/domic_care_logo_without_text-removebg-preview.png`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>DomicCare</title>
  <style>
    body { margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; }
    .wrapper { width: 100%; table-layout: fixed; background-color: #f8fafc; padding: 32px 0; }
    .main-table { max-width: 580px; margin: 0 auto; background-color: #ffffff; border-radius: 14px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 16px rgba(15, 23, 42, 0.05); }
    .top-accent-bar { height: 4px; background: linear-gradient(90deg, #1d4ed8, #3b82f6, #06b6d4); }
    .header { padding: 20px 28px; border-bottom: 1px solid #f1f5f9; background-color: #ffffff; }
    .header-table { width: 100%; }
    .logo-img { height: 38px; width: 38px; object-fit: contain; vertical-align: middle; }
    .brand-text { font-size: 20px; font-weight: 800; color: #0f172a; letter-spacing: -0.5px; vertical-align: middle; display: inline-block; margin-left: 8px; }
    .brand-accent { color: #2563eb; }
    .header-badge { display: inline-block; padding: 4px 12px; background-color: ${badgeBg}; color: ${badgeColor}; font-size: 11px; font-weight: 700; border-radius: 20px; letter-spacing: 0.5px; text-transform: uppercase; border: ${badgeBorder}; }
    .content { padding: 30px 28px; line-height: 1.6; }
    .greeting { font-size: 20px; font-weight: 800; color: #0f172a; margin-bottom: 12px; }
    .card { background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px 20px; margin: 22px 0; }
    .card-title { font-size: 14px; font-weight: 700; color: #0f172a; margin-top: 0; margin-bottom: 10px; }
    .button { display: inline-block; background-color: #2563eb; color: #ffffff !important; font-weight: 700; font-size: 14px; text-decoration: none; padding: 13px 30px; border-radius: 10px; text-align: center; box-shadow: 0 2px 8px rgba(37,99,235,0.25); }
    .footer { background-color: #fafafa; border-top: 1px solid #f1f5f9; padding: 20px 28px; text-align: center; font-size: 12px; color: #64748b; }
    .footer a { color: #2563eb; text-decoration: none; font-weight: 600; }
  </style>
</head>
<body>
  <div class="wrapper">
    <table class="main-table" width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <td class="top-accent-bar"></td>
      </tr>
      <tr>
        <td class="header">
          <table class="header-table" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td align="left" style="vertical-align: middle;">
                <img src="${logoSrc}" alt="DomicCare Logo" class="logo-img" width="38" height="38" style="height: 38px; width: 38px; object-fit: contain; vertical-align: middle; border: 0;" />
                <span class="brand-text">Domic<span class="brand-accent">Care</span></span>
              </td>
              <td align="right" style="vertical-align: middle;">
                <span class="header-badge">${badgeText}</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td class="content">
          ${contentHtml}
        </td>
      </tr>
      <tr>
        <td class="footer">
          <p style="margin: 0 0 6px;">Need assistance? Contact our care team at <a href="mailto:support@domiccare.com">support@domiccare.com</a></p>
          <p style="margin: 0;">&copy; 2026 DomicCare OOD. Sofia, Bulgaria. All rights reserved.</p>
        </td>
      </tr>
    </table>
  </div>
</body>
</html>`;
}

/**
 * Dispatch an email with safe fallback to console preview if SMTP secrets are not yet configured.
 */
async function sendEmail({
  to,
  subject,
  html,
}: {
  to: string;
  subject: string;
  html: string;
}) {
  const transporter = getTransporter();

  if (!transporter) {
    console.log(`\n================================================================`);
    console.log(`📨 [Nodemailer Preview Mode - SMTP credentials pending in .env.local]`);
    console.log(`To:      ${to}`);
    console.log(`From:    "${SMTP_FROM_NAME}" <${SMTP_FROM_EMAIL}>`);
    console.log(`Subject: ${subject}`);
    console.log(`================================================================\n`);
    return { success: true, previewMode: true };
  }

  try {
    const formattedFrom = `"${SMTP_FROM_NAME}" <${SMTP_FROM_EMAIL}>`;
    const generatedMessageId = `<${Date.now()}.${Math.random().toString(36).substring(2, 10)}@domiccare.com>`;
    const logoAttachment = getLogoAttachment();
    const attachments = logoAttachment ? [logoAttachment] : [];

    const info = await transporter.sendMail({
      from: formattedFrom,
      sender: SMTP_FROM_EMAIL,
      replyTo: SMTP_FROM_EMAIL,
      to,
      subject,
      html,
      messageId: generatedMessageId,
      attachments,
    });
    console.log(`[Nodemailer Dispatch SUCCESS] ID: ${info.messageId} to ${to}`);
    return { success: true, messageId: info.messageId };
  } catch (error: any) {
    console.error(`[Nodemailer Dispatch ERROR] Failed to send email to ${to}:`, error?.message || error);
    return { success: false, error: error?.message || "Email dispatch failed" };
  }
}

/**
 * 1. Signup Welcome Email
 */
export async function sendWelcomeEmail({
  to,
  fullName,
  roleTitle = "Family Member",
  loginUrl = buildAppFirstEmailLink("/login", APP_URL),
}: {
  to: string;
  fullName: string;
  roleTitle?: string;
  loginUrl?: string;
}) {
  const contentHtml = `
    <div class="greeting">Welcome aboard, ${fullName}! 👋</div>
    <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">
      Thank you for registering on <strong>DomicCare</strong> — Bulgaria's premier compassionate caregiving network. Your account (${roleTitle}) is ready.
    </p>
    <div class="card">
      <div class="card-title">Quick steps to get started:</div>
      <ul style="margin: 0; padding-left: 18px; font-size: 13px; color: #475569; line-height: 1.65;">
        <li style="margin-bottom: 6px;">Browse verified, background-checked caregivers across Sofia, Pleven, and throughout Bulgaria.</li>
        <li style="margin-bottom: 6px;">Schedule hourly or daily elder care, companion assistance, or specialized nursing.</li>
        <li style="margin-bottom: 0;">Directly chat and track all appointments on your personal dashboard.</li>
      </ul>
    </div>
    <div style="text-align: center; margin: 28px 0 12px;">
      <a href="${loginUrl}" class="button" target="_blank">Access Your Dashboard &rarr;</a>
    </div>
  `;

  const html = renderEmailShell({
    badgeText: "Welcome",
    badgeBg: "#eff6ff",
    badgeColor: "#1d4ed8",
    contentHtml,
  });

  return sendEmail({
    to,
    subject: `Welcome to DomicCare, ${fullName}! 🎉`,
    html,
  });
}

/**
 * 2. Password Reset Email
 */
export async function sendPasswordResetEmail({
  to,
  fullName = "User",
  resetUrl,
}: {
  to: string;
  fullName?: string;
  resetUrl: string;
}) {
  const contentHtml = `
    <div class="greeting">Password Reset Request</div>
    <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">
      Hello ${fullName}, we received a request to reset the password for your DomicCare account (<strong>${to}</strong>).
    </p>
    <div style="text-align: center; margin: 26px 0;">
      <a href="${resetUrl}" class="button" target="_blank">Reset My Password &rarr;</a>
    </div>
    <div style="background-color: #fffbeb; border-left: 4px solid #f59e0b; padding: 12px 16px; border-radius: 8px; margin: 20px 0; font-size: 13px; color: #92400e;">
      ⏰ <strong>Expiry Notice:</strong> This reset link is active for <strong>60 seconds</strong> for your security. If the link has elapsed, please request a fresh reset link from the forgot password page.
    </div>
    <p style="font-size: 12px; color: #64748b; margin-top: 20px; line-height: 1.5;">
      Button not working? Copy and paste this URL into your browser:<br>
      <a href="${resetUrl}" style="color: #2563eb; word-break: break-all;">${resetUrl}</a>
    </p>
  `;

  const html = renderEmailShell({
    badgeText: "Security",
    badgeBg: "#fef2f2",
    badgeColor: "#b91c1c",
    contentHtml,
  });

  return sendEmail({
    to,
    subject: `Reset Your DomicCare Password 🔐`,
    html,
  });
}

/**
 * 3. Booking & Payment Confirmation Email (Client Receipt)
 */
export async function sendBookingConfirmationEmail(params: Parameters<typeof sendClientPaymentReceiptEmail>[0]) {
  return sendClientPaymentReceiptEmail(params);
}

export async function sendClientPaymentReceiptEmail({
  to,
  userName,
  caregiverName,
  serviceName,
  appointmentDateTime,
  location,
  caregiverPayout,
  platformFee,
  totalAmount,
  bookingId,
  dashboardUrl = buildAppFirstEmailLink("/user/bookings", APP_URL),
}: {
  to: string;
  userName: string;
  caregiverName: string;
  serviceName: string;
  appointmentDateTime: string;
  location: string;
  caregiverPayout: number | string;
  platformFee: number | string;
  totalAmount: number | string;
  bookingId: string;
  dashboardUrl?: string;
}) {
  const contentHtml = `
    <div class="greeting">Appointment Confirmed & Paid! 🎉</div>
    <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">
      Thank you, <strong>${userName}</strong>. Your care session with <strong>${caregiverName}</strong> is officially booked and your payment has been processed. Here is your receipt summary:
    </p>

    <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.8px; color: #64748b; margin-top: 22px; margin-bottom: 10px;">
      Appointment Summary
    </div>
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 18px;">
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600; width: 38%;">Booking ID</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">#${bookingId.slice(0, 8).toUpperCase()}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Caregiver</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${caregiverName} ⭐ Verified</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Service</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${serviceName}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Date & Time</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${appointmentDateTime}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Care Location</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${location}</td>
      </tr>
    </table>

    <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.8px; color: #64748b; margin-top: 22px; margin-bottom: 10px;">
      Payment Summary (EUR)
    </div>
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; margin: 18px 0;">
      <tr>
        <td style="padding: 5px 12px; color: #475569; font-size: 13.5px;">Care Service Total:</td>
        <td style="padding: 5px 12px; text-align: right; font-weight: 600; font-size: 13.5px;">€${Number(totalAmount).toFixed(2)}</td>
      </tr>
      <tr>
        <td style="padding: 5px 12px; color: #475569; font-size: 13.5px;">Platform Protection & Escrow:</td>
        <td style="padding: 5px 12px; text-align: right; font-weight: 600; color: #059669; font-size: 13.5px;">Included</td>
      </tr>
      <tr style="border-top: 1px solid #e2e8f0;">
        <td style="padding: 10px 12px 5px; color: #0f172a; font-weight: 800; font-size: 15px;">Total Paid:</td>
        <td style="padding: 10px 12px 5px; text-align: right; color: #2563eb; font-weight: 800; font-size: 17px;">€${Number(totalAmount).toFixed(2)} EUR</td>
      </tr>
    </table>

    <div style="text-align: center; margin: 26px 0 10px;">
      <a href="${dashboardUrl}" class="button" target="_blank">View in Family Portal &rarr;</a>
    </div>
  `;

  const html = renderEmailShell({
    badgeText: "✔ Booked",
    badgeBg: "#ecfdf5",
    badgeColor: "#059669",
    badgeBorder: "1px solid #a7f3d0",
    contentHtml,
  });

  return sendEmail({
    to,
    subject: `Booking Confirmed & Payment Receipt - DomicCare`,
    html,
  });
}

/**
 * 4. Caregiver Payment Received & Schedule Confirmation Email
 */
export async function sendCaregiverPaymentReceivedEmail({
  to,
  caregiverName,
  clientName,
  serviceName,
  appointmentDateTime,
  location,
  caregiverPayout,
  bookingId,
  dashboardUrl = buildAppFirstEmailLink("/caregiver/bookings", APP_URL),
}: {
  to: string;
  caregiverName: string;
  clientName: string;
  serviceName: string;
  appointmentDateTime: string;
  location: string;
  caregiverPayout: number | string;
  bookingId: string;
  dashboardUrl?: string;
}) {
  const contentHtml = `
    <div class="greeting">Payment Received & Appointment Confirmed! 🎉</div>
    <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">
      Hello <strong>${caregiverName}</strong>, great news! <strong>${clientName}</strong> has completed payment for their upcoming care session. Your appointment schedule is locked in and your earnings are secured in escrow.
    </p>

    <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.8px; color: #64748b; margin-top: 22px; margin-bottom: 10px;">
      Appointment Details
    </div>
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 18px;">
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600; width: 38%;">Booking ID</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">#${bookingId.slice(0, 8).toUpperCase()}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Client Name</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${clientName}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Service</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${serviceName}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Date & Time</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${appointmentDateTime}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Care Location</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${location}</td>
      </tr>
    </table>

    <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.8px; color: #065f46; margin-top: 22px; margin-bottom: 10px;">
      Caregiver Earnings Summary
    </div>
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 12px; padding: 14px 16px; margin: 18px 0;">
      <tr>
        <td style="padding: 5px 12px; color: #065f46; font-size: 13.5px;">Your Payout:</td>
        <td style="padding: 5px 12px; text-align: right; color: #047857; font-weight: 800; font-size: 16px;">€${Number(caregiverPayout).toFixed(2)} EUR</td>
      </tr>
      <tr>
        <td style="padding: 5px 12px; color: #047857; font-size: 12px;">Escrow Status:</td>
        <td style="padding: 5px 12px; text-align: right; font-weight: 700; color: #059669; font-size: 12px;">Secured (Payout released on completion)</td>
      </tr>
    </table>

    <div style="text-align: center; margin: 26px 0 10px;">
      <a href="${dashboardUrl}" class="button" target="_blank">Open Caregiver Schedule &rarr;</a>
    </div>
  `;

  const html = renderEmailShell({
    badgeText: "✔ Booked",
    badgeBg: "#ecfdf5",
    badgeColor: "#059669",
    badgeBorder: "1px solid #a7f3d0",
    contentHtml,
  });

  return sendEmail({
    to,
    subject: `Payment Received & Appointment Confirmed - DomicCare`,
    html,
  });
}

/**
 * 5. Caregiver Notification: New Pending Booking / Job Request Received
 */
export async function sendBookingRequestReceivedToCaregiverEmail({
  to,
  caregiverName,
  clientName,
  serviceName,
  appointmentDateTime,
  location,
  estimatedPayout,
  notes,
  bookingId,
  dashboardUrl = buildAppFirstEmailLink("/caregiver/bookings", APP_URL),
}: {
  to: string;
  caregiverName: string;
  clientName: string;
  serviceName: string;
  appointmentDateTime: string;
  location: string;
  estimatedPayout: number | string;
  notes?: string;
  bookingId: string;
  dashboardUrl?: string;
}) {
  const contentHtml = `
    <div class="greeting">New Care Job Request Received! 📋</div>
    <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">
      Hello <strong>${caregiverName}</strong>, <strong>${clientName}</strong> has sent you a new booking request on DomicCare. Please review the details below and accept or decline in your Caregiver Portal.
    </p>

    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 18px;">
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600; width: 38%;">Request ID</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">#${bookingId.slice(0, 8).toUpperCase()}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Family / Client</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${clientName}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Service</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${serviceName}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Date & Time</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${appointmentDateTime}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Care Location</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${location}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Estimated Payout</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #059669; font-weight: 800;">€${Number(estimatedPayout).toFixed(2)} EUR</td>
      </tr>
      ${notes ? `<tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Care Notes</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #334155;">${notes}</td>
      </tr>` : ""}
    </table>

    <div style="text-align: center; margin: 26px 0 10px;">
      <a href="${dashboardUrl}" class="button" target="_blank">Review Request in Caregiver Portal &rarr;</a>
    </div>
  `;

  const html = renderEmailShell({
    badgeText: "New Job Request",
    badgeBg: "#fef3c7",
    badgeColor: "#b45309",
    badgeBorder: "1px solid #fde68a",
    contentHtml,
  });

  return sendEmail({
    to,
    subject: `New Care Job Request from ${clientName} - DomicCare`,
    html,
  });
}

/**
 * 6. Family Confirmation: Booking / Job Request Sent (Pending Caregiver Review)
 */
export async function sendBookingRequestConfirmationToFamilyEmail({
  to,
  userName,
  caregiverName,
  serviceName,
  appointmentDateTime,
  location,
  totalAmount,
  bookingId,
  dashboardUrl = buildAppFirstEmailLink("/user/bookings", APP_URL),
}: {
  to: string;
  userName: string;
  caregiverName: string;
  serviceName: string;
  appointmentDateTime: string;
  location: string;
  totalAmount: number | string;
  bookingId: string;
  dashboardUrl?: string;
}) {
  const contentHtml = `
    <div class="greeting">Booking Request Sent! ⏳</div>
    <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">
      Hello <strong>${userName}</strong>, your care request has been sent to <strong>${caregiverName}</strong> and is currently <strong>pending review</strong>. You will only be asked to complete payment once the caregiver accepts your request.
    </p>

    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 18px;">
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600; width: 38%;">Request ID</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">#${bookingId.slice(0, 8).toUpperCase()}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Caregiver</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${caregiverName}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Service</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${serviceName}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Date & Time</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${appointmentDateTime}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Care Location</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #0f172a; font-weight: 700;">${location}</td>
      </tr>
      <tr>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #64748b; font-weight: 600;">Estimated Total</td>
        <td style="padding: 9px 10px; border-bottom: 1px solid #f1f5f9; font-size: 13.5px; color: #2563eb; font-weight: 800;">€${Number(totalAmount).toFixed(2)} EUR</td>
      </tr>
    </table>

    <div style="text-align: center; margin: 26px 0 10px;">
      <a href="${dashboardUrl}" class="button" target="_blank">Track Request in My Bookings &rarr;</a>
    </div>
  `;

  const html = renderEmailShell({
    badgeText: "Pending Review",
    badgeBg: "#eff6ff",
    badgeColor: "#1d4ed8",
    badgeBorder: "1px solid #bfdbfe",
    contentHtml,
  });

  return sendEmail({
    to,
    subject: `Booking Request Sent to ${caregiverName} - DomicCare`,
    html,
  });
}

/**
 * 7. Family Notification: Caregiver Accepted Request (Payment Ready)
 */
export async function sendBookingAcceptedByCaregiverEmail({
  to,
  userName,
  caregiverName,
  serviceName,
  appointmentDateTime,
  location,
  totalAmount,
  bookingId,
  dashboardUrl = buildAppFirstEmailLink("/user/bookings", APP_URL),
}: {
  to: string;
  userName: string;
  caregiverName: string;
  serviceName: string;
  appointmentDateTime: string;
  location: string;
  totalAmount: number | string;
  bookingId: string;
  dashboardUrl?: string;
}) {
  const contentHtml = `
    <div class="greeting">Good News! ${caregiverName} Accepted Your Request ✅</div>
    <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">
      Hello <strong>${userName}</strong>, <strong>${caregiverName}</strong> has accepted your care request for <strong>${serviceName}</strong> on <strong>${appointmentDateTime}</strong>. Please complete payment of <strong>€${Number(totalAmount).toFixed(2)} EUR</strong> to lock in your appointment.
    </p>

    <div class="callout-box">
      <div style="font-weight: 700; color: #1e40af; margin-bottom: 4px; font-size: 13.5px;">Booking #${bookingId.slice(0, 8).toUpperCase()} • ${location}</div>
      <div style="font-size: 13px; color: #475569;">Total Due: <strong>€${Number(totalAmount).toFixed(2)} EUR</strong> (Protected by DomicCare Escrow)</div>
    </div>

    <div style="text-align: center; margin: 26px 0 10px;">
      <a href="${dashboardUrl}" class="button" target="_blank">Complete Payment Now &rarr;</a>
    </div>
  `;

  const html = renderEmailShell({
    badgeText: "Awaiting Payment",
    badgeBg: "#ecfdf5",
    badgeColor: "#059669",
    badgeBorder: "1px solid #a7f3d0",
    contentHtml,
  });

  return sendEmail({
    to,
    subject: `${caregiverName} Accepted Your Request — Complete Payment - DomicCare`,
    html,
  });
}

/**
 * 8. Caregiver / Provider Application Pending Review Confirmation Email
 */
export async function sendCaregiverApplicationPendingEmail({
  to,
  fullName,
  profileUrl = buildAppFirstEmailLink("/caregiver/profile", APP_URL),
}: {
  to: string;
  fullName: string;
  profileUrl?: string;
}) {
  const contentHtml = `
    <div class="greeting">Application Received & Under Review! 📝</div>
    <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">
      Hello <strong>${fullName}</strong>, thank you for submitting your caregiver profile and verification details to DomicCare. Your application is currently <strong>pending review</strong> by our administration team.
    </p>

    <div class="callout-box">
      <div style="font-weight: 700; color: #1e40af; margin-bottom: 6px; font-size: 13.5px;">What happens next?</div>
      <ul style="margin: 0; padding-left: 18px; font-size: 13px; color: #334155;">
        <li style="margin-bottom: 4px;">Our team verifies your qualifications, bio, and uploaded identity/medical documents.</li>
        <li style="margin-bottom: 4px;">Review typically takes <strong>24–48 business hours</strong>.</li>
        <li>Once approved, your profile will appear in family search results and you can start receiving care bookings.</li>
      </ul>
    </div>

    <div style="text-align: center; margin: 26px 0 10px;">
      <a href="${profileUrl}" class="button" target="_blank">View Application Status &rarr;</a>
    </div>
  `;

  const html = renderEmailShell({
    badgeText: "Pending Review",
    badgeBg: "#fef3c7",
    badgeColor: "#b45309",
    badgeBorder: "1px solid #fde68a",
    contentHtml,
  });

  return sendEmail({
    to,
    subject: `Caregiver Application Received — Pending Review - DomicCare`,
    html,
  });
}

/**
 * 9. Forgot Password — 6-Digit Email OTP Verification Code
 */
export async function sendPasswordResetOtpEmail({
  to,
  fullName,
  otp,
  expiresMinutes = 10,
}: {
  to: string;
  fullName: string;
  otp: string;
  expiresMinutes?: number;
}) {
  const contentHtml = `
    <div class="greeting">Password Reset Verification Code</div>
    <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">
      Hello <strong>${fullName}</strong>, we received a request to reset the password for your DomicCare account. Enter the 6-digit verification code below in the DomicCare app or web portal to continue:
    </p>

    <div style="text-align: center; margin: 24px 0;">
      <div style="display: inline-block; background-color: #eff6ff; border: 2px dashed #2563eb; border-radius: 14px; padding: 18px 32px;">
        <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; color: #1d4ed8; margin-bottom: 6px;">Your 6-Digit Reset Code</div>
        <div style="font-family: 'Courier New', Courier, monospace; font-size: 34px; font-weight: 900; letter-spacing: 10px; color: #0f172a; padding-left: 10px;">${otp}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">Security Notice</div>
      <ul style="margin: 0; padding-left: 18px; font-size: 13px; color: #475569;">
        <li style="margin-bottom: 4px;">This verification code expires in <strong>${expiresMinutes} minutes</strong> and can only be used once.</li>
        <li style="margin-bottom: 4px;">Never share this code with anyone — DomicCare staff will never ask for it.</li>
        <li>If you did not request a password reset, you can safely ignore this email and your password will remain unchanged.</li>
      </ul>
    </div>
  `;

  const html = renderEmailShell({
    badgeText: "Security Code",
    badgeBg: "#eff6ff",
    badgeColor: "#1d4ed8",
    badgeBorder: "1px solid #bfdbfe",
    contentHtml,
  });

  return sendEmail({
    to,
    subject: `${otp} is your DomicCare password reset code`,
    html,
  });
}

/**
 * 10. Account Deletion Confirmation Email
 */
export async function sendAccountDeletionConfirmationEmail({
  to,
  fullName,
  deletedAt = new Date().toISOString(),
}: {
  to: string;
  fullName: string;
  deletedAt?: string;
}) {
  const formattedDate = new Date(deletedAt).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  const termsUrl = `${APP_URL.replace(/\/$/, "")}/terms`;
  const privacyUrl = `${APP_URL.replace(/\/$/, "")}/privacy`;

  const contentHtml = `
    <div class="greeting">Your DomicCare Account Has Been Deleted</div>
    <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">
      Hello <strong>${fullName}</strong>, this email confirms that your DomicCare account was permanently deleted on <strong>${formattedDate} UTC</strong>.
    </p>

    <div class="card">
      <div class="card-title">What Happens to Your Data</div>
      <p style="font-size: 13px; color: #475569; margin: 0 0 10px;">
        Your personal profile information has been removed and anonymized in accordance with our
        <a href="${termsUrl}" style="color: #2563eb; font-weight: 700; text-decoration: underline;">Terms and Conditions</a>
        and
        <a href="${privacyUrl}" style="color: #2563eb; font-weight: 700; text-decoration: underline;">Privacy Policy</a>.
      </p>
      <p style="font-size: 12.5px; color: #64748b; margin: 0;">
        Where applicable, completed payment/transaction records may be retained in anonymized form strictly to comply with financial and tax regulations.
      </p>
    </div>

    <p style="font-size: 13px; color: #475569; margin: 16px 0 0;">
      Thank you for having been part of DomicCare. If you believe this deletion was made in error or have any questions, please reach out to <a href="mailto:support@domiccare.com" style="color: #2563eb; font-weight: 700;">support@domiccare.com</a>.
    </p>
  `;

  const html = renderEmailShell({
    badgeText: "Account Deleted",
    badgeBg: "#fef2f2",
    badgeColor: "#b91c1c",
    badgeBorder: "1px solid #fecaca",
    contentHtml,
  });

  return sendEmail({
    to,
    subject: "Confirmation: Your DomicCare Account Has Been Deleted",
    html,
  });
}
