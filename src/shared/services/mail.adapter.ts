export interface MailPayload {
  to: string;
  subject: string;
  text: string;
  link?: string;
  purpose?: string;
}

export interface CapturedMail extends MailPayload {
  sentAt: string;
}

class MailAdapter {
  private captured: CapturedMail[] = [];

  async sendMail(payload: MailPayload): Promise<{ delivered: boolean; transport: string; link?: string }> {
    const entry: CapturedMail = {
      ...payload,
      sentAt: new Date().toISOString(),
    };
    this.captured.push(entry);
    if (this.captured.length > 100) {
      this.captured.shift();
    }
    console.info(
      `[MailAdapter] To=${payload.to} | Subject="${payload.subject}" | Purpose=${payload.purpose || "general"}${
        payload.link ? ` | Link=${payload.link}` : ""
      }`
    );
    return {
      delivered: true,
      transport: "console",
      ...(payload.link ? { link: payload.link } : {}),
    };
  }

  getCaptured(): CapturedMail[] {
    return [...this.captured];
  }

  getLastSent(): CapturedMail | undefined {
    return this.captured[this.captured.length - 1];
  }

  clearCaptured(): void {
    this.captured = [];
  }
}

export const mailAdapter = new MailAdapter();
