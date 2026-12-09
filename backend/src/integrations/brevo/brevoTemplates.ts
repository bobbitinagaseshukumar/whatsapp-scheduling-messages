function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function wrapEmailLayout(title: string, bodyHtml: string): string {
  const safeTitle = escapeHtml(title);
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:24px 28px;background-color:#0f172a;color:#ffffff;">
                <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#16a34a;font-size:12px;font-weight:600;">WhatsApp Scheduler</span>
                <h1 style="margin:14px 0 0;font-size:20px;line-height:1.3;font-weight:700;">${safeTitle}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;font-size:15px;line-height:1.6;color:#334155;">
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:18px 28px;border-top:1px solid #e2e8f0;background-color:#f8fafc;font-size:12px;line-height:1.5;color:#64748b;">
                This automated security notification was sent by WhatsApp Scheduler. If you need assistance, please use the Support &amp; Contact section inside the application.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export interface RenderedEmailTemplate {
  subject: string;
  htmlContent: string;
  textContent: string;
}

export function buildRegistrationVerificationEmail(params: {
  fullName: string;
  otp: string;
  expiryMinutes: number;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const safeOtp = escapeHtml(params.otp);
  const subject = 'Verify your email address — WhatsApp Scheduler';

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Verify your email address',
      `<p>Hello ${safeName},</p>
       <p>Thank you for registering with <strong>WhatsApp Scheduler</strong>. Use the one-time verification code below to confirm control of your email address:</p>
       <div style="margin:24px 0;padding:18px;border-radius:12px;background-color:#f0fdf4;border:1px solid #bbf7d0;text-align:center;">
         <span style="font-size:30px;font-weight:700;letter-spacing:8px;color:#15803d;">${safeOtp}</span>
       </div>
       <p>This code expires in <strong>${params.expiryMinutes} minutes</strong>. Never share this code with anyone.</p>
       <p style="font-size:13px;color:#64748b;">If you did not create this account, you can safely ignore this message.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour WhatsApp Scheduler verification code is: ${params.otp}\n\nThis code expires in ${params.expiryMinutes} minutes. Never share this code with anyone.\nIf you did not create this account, please ignore this email.`,
  };
}

export function buildEmailVerifiedSuccessEmail(params: {
  fullName: string;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  return {
    subject: 'Email address verified — WhatsApp Scheduler',
    htmlContent: wrapEmailLayout(
      'Email Verified Successfully',
      `<p>Hello ${safeName},</p>
       <p>Your email address has been verified successfully.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour email address has been verified successfully.`,
  };
}

export function buildAccountPendingApprovalEmail(params: {
  fullName: string;
}): RenderedEmailTemplate {
  return buildEmailVerifiedPendingApprovalEmail(params);
}

export function buildEmailVerifiedPendingApprovalEmail(params: {
  fullName: string;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const subject = 'Email verified — Account awaiting administrator approval';

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Email verified & pending review',
      `<p>Hello ${safeName},</p>
       <p>Your email address has been verified successfully.</p>
       <p>Your account is now in the <strong>Pending Approval</strong> queue. An authorized administrator will review your registration before dashboard scheduling access is enabled.</p>
       <p>You will receive another email notification once your account review is complete.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour email address has been verified successfully.\nYour account is now waiting for administrator approval. You will receive an email once an administrator reviews your registration.`,
  };
}

export function buildAccountApprovedEmail(params: {
  fullName: string;
  loginUrl?: string;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const subject = 'Your WhatsApp Scheduler account is approved — you can now send messages';
  const safeLoginUrl = params.loginUrl ? escapeHtml(params.loginUrl) : null;
  const loginActionHtml = safeLoginUrl
    ? `<p style="margin-top:20px;"><a href="${safeLoginUrl}" style="display:inline-block;padding:12px 20px;border-radius:10px;background-color:#16a34a;color:#ffffff;font-weight:600;text-decoration:none;">Log in &amp; Start Messaging</a></p>`
    : '';
  const loginActionText = params.loginUrl ? `\n\nLog in here: ${params.loginUrl}` : '';

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Account Approved — You Can Now Send Messages',
      `<p>Hello ${safeName},</p>
       <p>Your <strong>WhatsApp Scheduler</strong> account has been approved by an administrator.</p>
       <p>You can now log in, connect your WhatsApp Business account via Meta, manage contacts, and schedule or send WhatsApp messages.</p>
       ${loginActionHtml}`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour WhatsApp Scheduler account has been approved! You can now log in, connect your WhatsApp Business account, and schedule or send WhatsApp messages.${loginActionText}`,
  };
}

export function buildAdminNewApprovalAlertEmail(params: {
  applicantName: string;
  applicantEmail: string;
  signupMethod: 'EMAIL_OTP' | 'GOOGLE';
  approvalsUrl: string;
}): RenderedEmailTemplate {
  const safeApplicantName = escapeHtml(params.applicantName);
  const safeApplicantEmail = escapeHtml(params.applicantEmail);
  const safeApprovalsUrl = escapeHtml(params.approvalsUrl);
  const methodLabel = params.signupMethod === 'GOOGLE' ? 'Google Sign-In' : 'Verified Email OTP';
  const subject = `New user awaiting approval: ${params.applicantName} (${params.applicantEmail})`;

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'New Account Pending Approval',
      `<p>A new user has verified their identity and is waiting for administrator review on <strong>WhatsApp Scheduler</strong>.</p>
       <div style="margin:18px 0;padding:14px 16px;border-radius:10px;background-color:#f8fafc;border:1px solid #e2e8f0;">
         <p style="margin:0 0 6px;"><strong>Applicant:</strong> ${safeApplicantName}</p>
         <p style="margin:0 0 6px;"><strong>Email:</strong> ${safeApplicantEmail}</p>
         <p style="margin:0;"><strong>Verification Method:</strong> ${escapeHtml(methodLabel)}</p>
       </div>
       <p>Open your Administrator Dashboard to approve or reject this application:</p>
       <p style="margin-top:16px;"><a href="${safeApprovalsUrl}" style="display:inline-block;padding:12px 20px;border-radius:10px;background-color:#0f172a;color:#ffffff;font-weight:600;text-decoration:none;">Review Pending Approvals</a></p>`,
    ),
    textContent: `New account awaiting administrator approval on WhatsApp Scheduler:\n\nApplicant: ${params.applicantName}\nEmail: ${params.applicantEmail}\nMethod: ${methodLabel}\n\nReview in the Admin Portal: ${params.approvalsUrl}`,
  };
}

export function buildAdminLoginOtpEmail(params: {
  fullName: string;
  otp: string;
  expiryMinutes: number;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const safeOtp = escapeHtml(params.otp);
  const subject = 'Administrator Portal login verification code — WhatsApp Scheduler';

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Administrator Sign-In Verification',
      `<p>Hello ${safeName},</p>
       <p>Enter this one-time verification code to complete your sign-in to the <strong>WhatsApp Scheduler Administrator Portal</strong>:</p>
       <div style="margin:24px 0;padding:18px;border-radius:12px;background-color:#f8fafc;border:1px solid #cbd5e1;text-align:center;">
         <span style="font-size:30px;font-weight:700;letter-spacing:8px;color:#0f172a;">${safeOtp}</span>
       </div>
       <p>This code expires in <strong>${params.expiryMinutes} minutes</strong> and is required for every administrator login.</p>
       <p style="font-size:13px;color:#b91c1c;">Security alert: If you did not attempt to sign in to the Admin Portal, do not share this code and change your password immediately.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour WhatsApp Scheduler Administrator Portal login verification code is: ${params.otp}\n\nThis code expires in ${params.expiryMinutes} minutes. If you did not initiate this login, secure your account immediately.`,
  };
}

export function buildAccountRejectedEmail(params: {
  fullName: string;
  reason?: string;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const reasonBlock = params.reason
    ? `<p><strong>Note:</strong> ${escapeHtml(params.reason)}</p>`
    : '';
  const subject = 'Update on your WhatsApp Scheduler registration';

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Registration Decision',
      `<p>Hello ${safeName},</p>
       <p>We reviewed your registration request for WhatsApp Scheduler and could not approve the account at this time.</p>
       ${reasonBlock}`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour registration request for WhatsApp Scheduler was not approved at this time.${params.reason ? `\nNote: ${params.reason}` : ''}`,
  };
}

export function buildAccountSuspendedEmail(params: {
  fullName: string;
  reason?: string;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const reasonBlock = params.reason
    ? `<p><strong>Reason:</strong> ${escapeHtml(params.reason)}</p>`
    : '';
  const subject = 'Important notice: Your WhatsApp Scheduler account has been suspended';

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Account Suspended',
      `<p>Hello ${safeName},</p>
       <p>Your <strong>WhatsApp Scheduler</strong> account has been suspended by an administrator, and active sessions have been signed out.</p>
       ${reasonBlock}
       <p>Please contact support if you believe this action requires review.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour WhatsApp Scheduler account has been suspended and active sessions were signed out.${params.reason ? `\nReason: ${params.reason}` : ''}\nPlease contact support if you believe this action requires review.`,
  };
}

export function buildAccountReactivatedEmail(params: { fullName: string }): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const subject = 'Your WhatsApp Scheduler account has been reactivated';

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Account Reactivated',
      `<p>Hello ${safeName},</p>
       <p>Your <strong>WhatsApp Scheduler</strong> account has been reactivated by an administrator.</p>
       <p>You may now log in again to resume managing your workspace.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour WhatsApp Scheduler account has been reactivated. You may now log in again.`,
  };
}

export function buildPasswordResetOtpEmail(params: {
  fullName: string;
  otp: string;
  expiryMinutes: number;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const safeOtp = escapeHtml(params.otp);
  const subject = 'Password reset verification code — WhatsApp Scheduler';

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Reset your password',
      `<p>Hello ${safeName},</p>
       <p>We received a request to reset your <strong>WhatsApp Scheduler</strong> password. Enter the verification code below to proceed:</p>
       <div style="margin:24px 0;padding:18px;border-radius:12px;background-color:#f8fafc;border:1px solid #cbd5e1;text-align:center;">
         <span style="font-size:30px;font-weight:700;letter-spacing:8px;color:#0f172a;">${safeOtp}</span>
       </div>
       <p>This code expires in <strong>${params.expiryMinutes} minutes</strong> and can only be used once.</p>
       <p style="font-size:13px;color:#b91c1c;">Security notice: If you did not request a password reset, do not share this code and review your account security immediately.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour WhatsApp Scheduler password reset code is: ${params.otp}\n\nThis code expires in ${params.expiryMinutes} minutes. If you did not request this reset, ignore this email and secure your account.`,
  };
}

export function buildPasswordChangeOtpEmail(params: {
  fullName: string;
  otp: string;
  expiryMinutes: number;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const safeOtp = escapeHtml(params.otp);
  const subject = 'Confirm your password change — WhatsApp Scheduler';

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Verify Password Change Request',
      `<p>Hello ${safeName},</p>
       <p>We received a request to change the password on your <strong>WhatsApp Scheduler</strong> account. Enter this one-time verification code to authorize the password update:</p>
       <div style="margin:24px 0;padding:18px;border-radius:12px;background-color:#f8fafc;border:1px solid #cbd5e1;text-align:center;">
         <span style="font-size:30px;font-weight:700;letter-spacing:8px;color:#0f172a;">${safeOtp}</span>
       </div>
       <p>This code expires in <strong>${params.expiryMinutes} minutes</strong> and can only be used once.</p>
       <p style="font-size:13px;color:#b91c1c;">Security notice: If you did not initiate a password change, do not share this code and review your active sessions immediately.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour WhatsApp Scheduler password change verification code is: ${params.otp}\n\nThis code expires in ${params.expiryMinutes} minutes and can only be used once. If you did not request this change, ignore this email and review your active sessions immediately.`,
  };
}

export function buildPasswordChangedEmail(params: { fullName: string }): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const subject = 'Your password was changed — WhatsApp Scheduler';

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Password Updated',
      `<p>Hello ${safeName},</p>
       <p>This confirmation lets you know that your WhatsApp Scheduler password was successfully updated and previous active sessions were revoked.</p>
       <p style="font-size:13px;color:#b91c1c;">If you did not perform this change, please reset your password immediately or contact support.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour WhatsApp Scheduler password was changed and previous active sessions were revoked. If you did not make this change, reset your password immediately.`,
  };
}

export function buildEmailChangeOtpEmail(params: {
  fullName: string;
  newEmail: string;
  otp: string;
  expiryMinutes: number;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const safeNewEmail = escapeHtml(params.newEmail);
  const safeOtp = escapeHtml(params.otp);
  const subject = 'Confirm your new email address — WhatsApp Scheduler';

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Verify New Email Address',
      `<p>Hello ${safeName},</p>
       <p>We received a request to change the login email address for your <strong>WhatsApp Scheduler</strong> account to <strong>${safeNewEmail}</strong>. Enter this one-time verification code to complete the update:</p>
       <div style="margin:24px 0;padding:18px;border-radius:12px;background-color:#f0fdf4;border:1px solid #bbf7d0;text-align:center;">
         <span style="font-size:30px;font-weight:700;letter-spacing:8px;color:#15803d;">${safeOtp}</span>
       </div>
       <p>This code expires in <strong>${params.expiryMinutes} minutes</strong> and can only be used once.</p>
       <p style="font-size:13px;color:#64748b;">If you did not request this email change, you can safely ignore this message.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour WhatsApp Scheduler email change verification code for ${params.newEmail} is: ${params.otp}\n\nThis code expires in ${params.expiryMinutes} minutes and can only be used once. If you did not request this change, you can ignore this email.`,
  };
}

export function buildEmailChangedNoticeEmail(params: {
  fullName: string;
  oldEmail: string;
  newEmail: string;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const safeOldEmail = escapeHtml(params.oldEmail);
  const safeNewEmail = escapeHtml(params.newEmail);
  const subject = 'Your login email address was changed — WhatsApp Scheduler';

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Login Email Address Updated',
      `<p>Hello ${safeName},</p>
       <p>This security alert confirms that the login email address on your <strong>WhatsApp Scheduler</strong> account was changed from <strong>${safeOldEmail}</strong> to <strong>${safeNewEmail}</strong>, and previous active sessions were revoked.</p>
       <p style="font-size:13px;color:#b91c1c;">If you did not authorize this change, please contact platform support immediately.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour WhatsApp Scheduler login email was changed from ${params.oldEmail} to ${params.newEmail} and previous active sessions were revoked. If you did not authorize this change, contact support immediately.`,
  };
}

export function buildProfileChangeOtpEmail(params: {
  fullName: string;
  changeSummary: string;
  otp: string;
  expiryMinutes: number;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const safeSummary = escapeHtml(params.changeSummary);
  const safeOtp = escapeHtml(params.otp);
  const subject = 'Confirm your account profile update — WhatsApp Scheduler';

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Verify Account Profile Update',
      `<p>Hello ${safeName},</p>
       <p>We received a request to update sensitive details on your <strong>WhatsApp Scheduler</strong> account (${safeSummary}). Enter this 6-digit verification code to confirm the change:</p>
       <div style="margin:24px 0;padding:18px;border-radius:12px;background-color:#f0fdf4;border:1px solid #bbf7d0;text-align:center;">
         <span style="font-size:30px;font-weight:700;letter-spacing:8px;color:#15803d;">${safeOtp}</span>
       </div>
       <p>This code expires in <strong>${params.expiryMinutes} minutes</strong> and can only be used once.</p>
       <p style="font-size:13px;color:#b91c1c;">If you did not initiate this request, do not share this code and review your security settings immediately.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour WhatsApp Scheduler verification code to confirm (${params.changeSummary}) is: ${params.otp}\n\nThis code expires in ${params.expiryMinutes} minutes and can only be used once.`,
  };
}

export function buildProfileChangedNoticeEmail(params: {
  fullName: string;
  updatedFieldsSummary: string;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const safeSummary = escapeHtml(params.updatedFieldsSummary);
  const subject = 'Account profile updated — WhatsApp Scheduler';

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Account Details Updated',
      `<p>Hello ${safeName},</p>
       <p>This security confirmation lets you know your <strong>WhatsApp Scheduler</strong> account details were updated (${safeSummary}) following OTP verification.</p>
       <p style="font-size:13px;color:#b91c1c;">If you did not perform this change, please review your active sessions and password immediately.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour WhatsApp Scheduler account details were updated (${params.updatedFieldsSummary}) following OTP verification.`,
  };
}

export function buildScheduledMessageSentEmail(params: {
  fullName: string;
  recipientName: string;
  recipientPhoneE164: string;
  metaMessageId: string;
  sentAtIso: string;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const safeRecipient = escapeHtml(params.recipientName);
  const safePhone = escapeHtml(params.recipientPhoneE164);
  const safeMetaId = escapeHtml(params.metaMessageId);
  const safeSentAt = escapeHtml(params.sentAtIso);
  const subject = `WhatsApp message sent to ${params.recipientName} — WhatsApp Scheduler`;

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Scheduled WhatsApp Message Accepted by Meta',
      `<p>Hello ${safeName},</p>
       <p>Your scheduled WhatsApp message to <strong>${safeRecipient}</strong> (${safePhone}) was accepted by Official Meta WhatsApp Cloud API.</p>
       <div style="margin:18px 0;padding:14px 16px;border-radius:10px;background-color:#f0fdf4;border:1px solid #bbf7d0;">
         <p style="margin:0 0 6px;"><strong>Recipient:</strong> ${safeRecipient} (${safePhone})</p>
         <p style="margin:0 0 6px;"><strong>Sent at (UTC):</strong> ${safeSentAt}</p>
         <p style="margin:0;"><strong>Meta Message ID:</strong> ${safeMetaId}</p>
       </div>
       <p style="font-size:13px;color:#64748b;">Final Delivered / Read handset receipts will appear automatically in your Sent Messages history as Meta webhooks arrive.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour scheduled WhatsApp message to ${params.recipientName} (${params.recipientPhoneE164}) was accepted by Meta Cloud API at ${params.sentAtIso}.\nMeta Message ID: ${params.metaMessageId}`,
  };
}

export function buildScheduledMessageFailedEmail(params: {
  fullName: string;
  recipientName: string;
  recipientPhoneE164: string;
  failureCode: string;
  failureReason: string;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const safeRecipient = escapeHtml(params.recipientName);
  const safePhone = escapeHtml(params.recipientPhoneE164);
  const safeCode = escapeHtml(params.failureCode);
  const safeReason = escapeHtml(params.failureReason);
  const subject = `WhatsApp message delivery failed for ${params.recipientName} — WhatsApp Scheduler`;

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'Scheduled WhatsApp Delivery Alert',
      `<p>Hello ${safeName},</p>
       <p>Your scheduled WhatsApp message to <strong>${safeRecipient}</strong> (${safePhone}) could not be delivered.</p>
       <div style="margin:18px 0;padding:14px 16px;border-radius:10px;background-color:#fef2f2;border:1px solid #fecaca;">
         <p style="margin:0 0 6px;"><strong>Failure Code:</strong> ${safeCode}</p>
         <p style="margin:0;"><strong>Reason:</strong> ${safeReason}</p>
       </div>
       <p>The original message record has been preserved permanently in your <strong>Failed Messages</strong> tab for inspection or retry.</p>`,
    ),
    textContent: `Hello ${params.fullName},\n\nYour scheduled WhatsApp message to ${params.recipientName} (${params.recipientPhoneE164}) failed.\nCode: ${params.failureCode}\nReason: ${params.failureReason}\n\nOpen the Failed Messages tab in your dashboard to review or retry.`,
  };
}

export function buildScheduledMessageDeliveredEmail(params: {
  fullName: string;
  recipientName: string;
  recipientPhoneE164: string;
  metaMessageId: string;
  deliveredAtIso: string;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(params.fullName);
  const safeRecipient = escapeHtml(params.recipientName);
  const safePhone = escapeHtml(params.recipientPhoneE164);
  const safeMetaId = escapeHtml(params.metaMessageId);
  const safeDeliveredAt = escapeHtml(params.deliveredAtIso);
  const subject = `WhatsApp message delivered to ${params.recipientName} — WhatsApp Scheduler`;

  return {
    subject,
    htmlContent: wrapEmailLayout(
      'WhatsApp Delivery Confirmed',
      `<p>Hello ${safeName},</p>
       <p>Meta WhatsApp Cloud API confirmed delivery of your scheduled message to <strong>${safeRecipient}</strong> (${safePhone}).</p>
       <div style="margin:18px 0;padding:14px 16px;border-radius:10px;background-color:#f0fdf4;border:1px solid #bbf7d0;">
         <p style="margin:0 0 6px;"><strong>Recipient:</strong> ${safeRecipient} (${safePhone})</p>
         <p style="margin:0 0 6px;"><strong>Delivered at (UTC):</strong> ${safeDeliveredAt}</p>
         <p style="margin:0;"><strong>Meta Message ID:</strong> ${safeMetaId}</p>
       </div>`,
    ),
    textContent: `Hello ${params.fullName},\n\nMeta WhatsApp Cloud API confirmed delivery of your scheduled message to ${params.recipientName} (${params.recipientPhoneE164}) at ${params.deliveredAtIso}.\nMeta Message ID: ${params.metaMessageId}`,
  };
}
