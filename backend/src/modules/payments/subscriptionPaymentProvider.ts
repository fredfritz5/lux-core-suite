// The provider-agnostic boundary a future real Pesapal integration plugs
// into without rewriting the subscription system. This phase ships one
// implementation — ManualDevPaymentProvider — that creates a PENDING
// intent and never auto-approves it. That's deliberate: it models "ops
// manually confirmed a bank transfer / mobile money payment," the honest
// dev-mode equivalent of a real payment flow, rather than fabricating a
// payment success the platform never actually received. A Super Admin
// action (see subscriptionService.ts's setSubscriptionStatus) is what
// actually moves a Subscription from PENDING/TRIAL to ACTIVE — subscription
// activation is never coupled directly to a frontend button.
//
// No PaymentIntent Prisma table this phase — nothing in the current flow
// (onboarding creates TRIAL directly, no payment gate blocks it) needs to
// persist intents yet. This interface exists so that wiring one in later,
// alongside a real PesapalPaymentProvider implementation, doesn't require
// touching the subscription system itself.

export type PaymentIntentStatus = "PENDING" | "APPROVED" | "FAILED";

export interface PaymentIntent {
  id: string;
  status: PaymentIntentStatus;
  providerRef?: string;
  amount: number;
  currency: string;
}

export interface CreateIntentInput {
  tenantId: string;
  subscriptionId: string;
  amount: number;
  currency: string;
}

export interface PaymentProvider {
  createIntent(input: CreateIntentInput): Promise<PaymentIntent>;
}

// Dev-mode implementation — logs the intent, always PENDING, never
// fabricates approval. Swap for a real PesapalPaymentProvider later
// without changing any caller of PaymentProvider.
export class ManualDevPaymentProvider implements PaymentProvider {
  async createIntent(input: CreateIntentInput): Promise<PaymentIntent> {
    const id = `dev_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    console.log(
      `[subscription-payment] PENDING intent ${id} — tenant ${input.tenantId}, subscription ${input.subscriptionId}, ${input.amount} ${input.currency}. No real payment provider is connected; a Super Admin must confirm this manually.`,
    );
    return { id, status: "PENDING", amount: input.amount, currency: input.currency };
  }
}

export const subscriptionPaymentProvider: PaymentProvider = new ManualDevPaymentProvider();
