import { env } from "./env.js";
import { IntegrationDisabledError, type IntegrationName } from "./runtimeMode.js";

// P-Pilot-2 — the single gate in front of every call that can reach the outside world.
//
// Call assertIntegrationEnabled(...) as the FIRST statement of a function that is about to talk to a
// payment gateway, send a message, upload to external storage, call the AI provider or poll an
// external calendar. In a disabled environment it throws IntegrationDisabledError (HTTP 503) before
// any request is built, any credential is read or any database row is written. A function that
// writes a "pending" record before its external call must be gated BEFORE that write.
export function integrationsDisabled(): boolean {
  return env.integrationsMode === "disabled";
}

export function assertIntegrationEnabled(name: IntegrationName): void {
  if (integrationsDisabled()) throw new IntegrationDisabledError(name);
}
