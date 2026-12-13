// External notification channels. Real provider boundaries: each reports delivered=false when it is
// not configured, so nothing pretends a message was sent. Configure in .env to enable.
export type ChannelResult = { delivered: boolean; reason?: string };

export interface EmailChannel { send(m: { to: string; subject: string; text: string }): Promise<ChannelResult> }
export interface WhatsAppChannel { send(m: { to: string; template: string; params: string[] }): Promise<ChannelResult> }

export const emailChannel: EmailChannel = {
  async send() {
    // To enable: set SMTP_HOST/SMTP_USER/SMTP_PASS and implement with an SMTP library (e.g. nodemailer).
    return { delivered: false, reason: "Email provider not configured (SMTP_* env vars missing)" };
  },
};

export const whatsappChannel: WhatsAppChannel = {
  async send() {
    // To enable: use an approved WhatsApp Business API provider; set WHATSAPP_API_URL and WHATSAPP_TOKEN.
    return { delivered: false, reason: "WhatsApp provider not configured" };
  },
};
