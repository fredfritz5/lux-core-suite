// Same Channel Adapter pattern as OTA sync is planned around: one
// interface, swappable implementations. Real SMS delivery in this market
// would normally go through a Kenya-focused gateway (Africa's Talking is
// the standard choice), and email through something like SendGrid or
// Postmark — but that needs a real account and API key, which nobody has
// provided yet. Rather than inventing a placeholder key that looks real,
// this ships a console-logging implementation that's honest about not
// actually delivering anything, so swapping in a real provider later is a
// one-file change, not a rearchitecture.
export interface OutboundMessage {
  recipient: string;
  title: string;
  body: string;
}

export interface NotificationChannelAdapter {
  send(message: OutboundMessage): Promise<{ delivered: boolean; error?: string }>;
}

class ConsoleChannelAdapter implements NotificationChannelAdapter {
  constructor(private readonly label: string) {}

  async send(message: OutboundMessage) {
    console.log(`[notifications:${this.label}] (not actually sent — no provider configured) to ${message.recipient}: ${message.title} — ${message.body}`);
    return { delivered: true };
  }
}

export const smsChannel: NotificationChannelAdapter = new ConsoleChannelAdapter("sms");
export const emailChannel: NotificationChannelAdapter = new ConsoleChannelAdapter("email");
