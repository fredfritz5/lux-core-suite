import { Resend } from "resend";
import nodemailer from "nodemailer";
import { env } from "../../config/env.js";

const resend = env.email.resend.apiKey ? new Resend(env.email.resend.apiKey) : null;

// Created lazily, once, on first send — not at module load, since the
// gmail branch's config is only required when EMAIL_PROVIDER=gmail is
// actually selected (mirrors how llm.ts picks its provider).
let gmailTransporter: ReturnType<typeof nodemailer.createTransport> | null = null;
function getGmailTransporter() {
  if (!gmailTransporter) {
    if (!env.email.gmail.user || !env.email.gmail.appPassword) {
      throw new Error("EMAIL_PROVIDER=gmail requires GMAIL_USER and GMAIL_APP_PASSWORD to be set.");
    }
    gmailTransporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: env.email.gmail.user, pass: env.email.gmail.appPassword },
    });
  }
  return gmailTransporter;
}

// Ported from main (Configure Brevo SMTP email integration, 2026-08-17) —
// production runs on this provider. Same lazy-singleton shape as
// getGmailTransporter above.
let brevoTransporter: ReturnType<typeof nodemailer.createTransport> | null = null;
function getBrevoTransporter() {
  if (!brevoTransporter) {
    if (!env.email.brevo.user || !env.email.brevo.password) {
      throw new Error("EMAIL_PROVIDER=brevo requires BREVO_SMTP_USER and BREVO_SMTP_PASSWORD to be set.");
    }
    brevoTransporter = nodemailer.createTransport({
      host: env.email.brevo.host,
      port: env.email.brevo.port,
      secure: false,
      auth: { user: env.email.brevo.user, pass: env.email.brevo.password },
    });
  }
  return brevoTransporter;
}

// The one place any real transactional email (guest portal activation,
// password resets, future booking confirmations) actually goes out —
// everything else builds an HTML string and calls this. Distinct from
// modules/notifications/channelAdapter.ts, which is for short in-app/SMS-
// style pushes (title + body), not a full branded HTML email.
//
// EMAIL_PROVIDER picks the transport (see config/env.ts) — "gmail" sends
// through a real Gmail account's own SMTP (a stopgap until a real domain
// is verified with Resend/Brevo), "resend" is the original path, kept
// working so switching back later is a one-line env change.
export async function sendEmail(input: { to: string; subject: string; html: string }): Promise<{
  delivered: boolean;
  error?: string;
}> {
  try {
    if (env.email.provider === "gmail") {
      const fromAddress = env.email.gmail.fromAddress ?? env.email.gmail.user!;
      await getGmailTransporter().sendMail({
        from: fromAddress,
        to: input.to,
        subject: input.subject,
        html: input.html,
      });
      return { delivered: true };
    }

    if (env.email.provider === "brevo") {
      if (!env.email.brevo.fromAddress) {
        throw new Error("EMAIL_PROVIDER=brevo requires BREVO_FROM_ADDRESS to be set.");
      }
      await getBrevoTransporter().sendMail({
        from: env.email.brevo.fromAddress,
        to: input.to,
        subject: input.subject,
        html: input.html,
      });
      return { delivered: true };
    }

    if (!resend) {
      throw new Error("EMAIL_PROVIDER=resend requires RESEND_API_KEY to be set.");
    }
    const result = await resend.emails.send({
      from: env.email.resend.fromAddress,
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
