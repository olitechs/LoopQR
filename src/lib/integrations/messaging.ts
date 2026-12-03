/**
 * Ships a mock messaging provider only. The Edge Function mirror logs
 * to the function logs; in the browser this logs to the console. Real
 * Real Twilio/Resend providers are Phase 7.
 */
export interface MessagingProvider {
  sendSMS(to: string, body: string): Promise<void>;
  sendEmail(to: string, subject: string, body: string): Promise<void>;
}

export const messagingProvider: MessagingProvider = {
  async sendSMS(to, body) {
    console.info(`[messaging:mock] SMS to ${to}: ${body}`);
  },
  async sendEmail(to, subject, body) {
    console.info(`[messaging:mock] Email to ${to} subject="${subject}": ${body}`);
  },
};
