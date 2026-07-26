// Inline styles only, no external stylesheet — email clients (Gmail,
// Outlook) strip or ignore <link>/<style> tags inconsistently, so every
// rule that matters has to live directly on the element.
const PRIMARY = "#2F6B4F";
const INK = "#1F2933";

function formatDate(d: Date): string {
  return d.toLocaleDateString("en-KE", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

export function renderActivationEmail(input: {
  guestName: string;
  hotelName: string;
  reservationId: string;
  roomLabel: string;
  checkIn: Date;
  checkOut: Date;
  loginUrl: string;
  setPasswordUrl: string | null;
}): string {
  const confirmationNumber = input.reservationId.slice(-8).toUpperCase();
  const ctaUrl = input.setPasswordUrl ?? input.loginUrl;
  const ctaLabel = input.setPasswordUrl ? "Set up your portal" : "View your stay";

  return `
<div style="font-family: -apple-system, Helvetica, Arial, sans-serif; max-width: 480px; margin: 0 auto; color: ${INK};">
  <div style="background: ${INK}; padding: 32px 32px 24px; color: #fff;">
    <div style="font-size: 22px; letter-spacing: -0.01em;">${input.hotelName}</div>
    <div style="margin-top: 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.14em; color: rgba(255,255,255,0.7);">Guest Portal</div>
  </div>

  <div style="padding: 32px;">
    <p style="font-size: 16px; margin: 0 0 16px;">Hi ${input.guestName},</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 24px; color: #4B5563;">
      ${
        input.setPasswordUrl
          ? "Your guest portal is ready — set a password below to view your stay, message reception, and manage your booking online."
          : "Your account is already active from a previous stay — here are the details for your upcoming visit."
      }
    </p>

    <div style="border: 1px solid #E5E7EB; padding: 20px; margin-bottom: 24px;">
      <table style="width: 100%; font-size: 14px; border-collapse: collapse;">
        <tr><td style="color: #6B7280; padding: 4px 0;">Confirmation number</td><td style="text-align: right; font-weight: 600;">${confirmationNumber}</td></tr>
        <tr><td style="color: #6B7280; padding: 4px 0;">Room</td><td style="text-align: right; font-weight: 600;">${input.roomLabel}</td></tr>
        <tr><td style="color: #6B7280; padding: 4px 0;">Arrival</td><td style="text-align: right; font-weight: 600;">${formatDate(input.checkIn)}</td></tr>
        <tr><td style="color: #6B7280; padding: 4px 0;">Departure</td><td style="text-align: right; font-weight: 600;">${formatDate(input.checkOut)}</td></tr>
      </table>
    </div>

    <a href="${ctaUrl}" style="display: inline-block; background: ${PRIMARY}; color: #fff; padding: 12px 28px; font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; text-decoration: none;">${ctaLabel}</a>

    ${
      input.setPasswordUrl
        ? `<p style="margin-top: 16px; font-size: 13px; color: #6B7280;">This link expires in 24 hours. Already have a password? <a href="${input.loginUrl}" style="color: ${PRIMARY};">Log in instead</a>.</p>`
        : ""
    }

    <p style="margin-top: 32px; font-size: 13px; color: #6B7280; border-top: 1px solid #E5E7EB; padding-top: 16px;">
      Questions about your stay? Reply to this email or contact the front desk directly.
    </p>
  </div>
</div>`;
}
