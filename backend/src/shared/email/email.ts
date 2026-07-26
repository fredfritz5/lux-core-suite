import { Resend } from "resend";
import { env } from "../../config/env.js";

const resend = new Resend(env.resend.apiKey);

// The one place any real transactional email (guest portal activation,
// password resets, future booking confirmations) actually goes out —
// everything else builds an HTML string and calls this. Distinct from
// modules/notifications/channelAdapter.ts, which is for short in-app/SMS-
// style pushes (title + body), not a full branded HTML email.
export async function sendEmail(input: { to: string; subject: string; html: string }): Promise<{
  delivered: boolean;
  error?: string;
}> {
  try {
    const result = await resend.emails.send({
      from: env.resend.fromAddress,
      to: input.to,
      subject: input.subject,
      html: input.html,
    });
    if (result.error) {
      console.error("[email] Resend rejected the send:", result.error);
      return { delivered: false, error: result.error.message };
    }
    return { delivered: true };
  } catch (error) {
    console.error("[email] Failed to send:", error);
    return { delivered: false, error: error instanceof Error ? error.message : "Unknown error" };
  }
}
