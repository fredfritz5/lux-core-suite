import { Resend } from "resend";
import { integrationsDisabled } from "../../config/integrations.js";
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

// A rough but genuinely useful plain-text fallback — strips tags, decodes
// the handful of entities this codebase's own templates actually use,
// and collapses whitespace. Every email sent here is our own simple
// transactional HTML (never third-party/untrusted markup), so this
// doesn't need to be a real HTML parser — just enough that an inbox
// that prefers/requires a text part (and a spam filter scoring HTML-only
// mail down) both see real, readable content instead of nothing.
function htmlToPlainText(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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
//
// Every send includes a plain-text alternative and a List-Unsubscribe
// header — both are things spam filters (Gmail/Yahoo's bulk-sender rules
// especially) actively check for on any automated mail, transactional or
// not, and this codebase sent neither before. This alone doesn't fix
// deliverability — the bigger factor is that no sending domain has SPF/
// DKIM/DMARC configured, which is a DNS/domain task outside this
// codebase, not something a code change can complete on its own.
export async function sendEmail(input: { to: string; subject: string; html: string }): Promise<{
  delivered: boolean;
  error?: string;
}> {
  // Fail closed: nothing is built, no transport is created, nothing is sent. Same contract callers already
  // handle for any send failure ({ delivered: false }), so no caller needs to change.
  if (integrationsDisabled()) {
    return { delivered: false, error: "E-mail is turned off in this environment. Nothing was sent." };
  }
  const text = htmlToPlainText(input.html);

  try {
    if (env.email.provider === "gmail") {
      const fromAddress = env.email.gmail.fromAddress ?? env.email.gmail.user!;
      await getGmailTransporter().sendMail({
        from: fromAddress,
        to: input.to,
        subject: input.subject,
        html: input.html,
        text,
        headers: { "List-Unsubscribe": `<mailto:${fromAddress}?subject=unsubscribe>` },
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
        text,
        headers: { "List-Unsubscribe": `<mailto:${env.email.brevo.fromAddress}?subject=unsubscribe>` },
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
      text,
      headers: { "List-Unsubscribe": `<mailto:${env.email.resend.fromAddress}?subject=unsubscribe>` },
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
