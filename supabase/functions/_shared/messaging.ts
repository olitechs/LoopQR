/**
 * Phase 3 ships a mock messaging provider only. It writes the message to the
 * Edge Function logs so reward issuance can be verified without an SMS or
 * email account. Real Twilio/Resend providers arrive in Phase 4.
 */
export interface MessagingProvider {
  sendSMS(to: string, body: string): Promise<void>;
  sendEmail(to: string, subject: string, body: string): Promise<void>;
}

function maskPhone(phone: string): string {
  return phone.length <= 4 ? "***" : `${phone.slice(0, 2)}***${phone.slice(-2)}`;
}

function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  if (!domain) {
    return "***";
  }
  return `${name.slice(0, 2)}***@${domain}`;
}

export const messagingProvider: MessagingProvider = {
  async sendSMS(to, body) {
    console.log(`[messaging:mock] SMS to ${maskPhone(to)}: ${body}`);
  },
  async sendEmail(to, subject, body) {
    console.log(
      `[messaging:mock] Email to ${maskEmail(to)} subject="${subject}": ${body}`,
    );
  },
};
