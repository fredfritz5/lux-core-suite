// Inline styles only, no external stylesheet — same reasoning as
// activationEmailTemplate.ts: email clients strip or ignore <link>/<style>
// tags inconsistently.
const PRIMARY = "#2F6B4F";
const INK = "#1F2933";

export function renderPasswordResetEmail(input: { guestName: string; hotelName: string; resetUrl: string }): string {
  return `
<div style="font-family: -apple-system, Helvetica, Arial, sans-serif; max-width: 480px; margin: 0 auto; color: ${INK};">
  <div style="background: ${INK}; padding: 32px 32px 24px; color: #fff;">
    <div style="font-size: 22px; letter-spacing: -0.01em;">${input.hotelName}</div>
    <div style="margin-top: 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.14em; color: rgba(255,255,255,0.7);">Guest Portal</div>
  </div>

  <div style="padding: 32px;">
    <p style="font-size: 16px; margin: 0 0 16px;">Hi ${input.guestName},</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 24px; color: #4B5563;">
      We received a request to reset your guest portal password. Click below to choose a new one.
    </p>

    <a href="${input.resetUrl}" style="display: inline-block; background: ${PRIMARY}; color: #fff; padding: 12px 28px; font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; text-decoration: none;">Reset password</a>

    <p style="margin-top: 16px; font-size: 13px; color: #6B7280;">This link expires in 24 hours. If you didn't request this, you can safely ignore this email — your password won't change.</p>

    <p style="margin-top: 32px; font-size: 13px; color: #6B7280; border-top: 1px solid #E5E7EB; padding-top: 16px;">
      Questions about your stay? Reply to this email or contact the front desk directly.
    </p>
  </div>
</div>`;
}
