import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createTransport, type Transporter } from "nodemailer";
import type { MailConfiguration } from "../../config/mail.config";

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
}

/** An email with an HTML part, its own sender and extra headers. */
export interface RichEmail extends OutgoingEmail {
  html?: string;
  /** "Name <address>"; the default sender when left out. */
  from?: string;
  replyTo?: string;
  headers?: Record<string, string>;
}

/**
 * What happened to one email. `logged`: printed to the console because SMTP
 * isn't set up (development only). `permanent`: the server refused it for
 * good (a 5xx reply), so retrying won't help.
 */
export interface DeliveryResult {
  sent: boolean;
  logged: boolean;
  permanent: boolean;
  error?: string;
}

export interface OutgoingSms {
  to: string;
  text: string;
}

/**
 * Sends email over SMTP and SMS through a provider. Until credentials are set,
 * development builds print messages to the API console (the equivalent of
 * the demo inbox); production builds refuse and log an error instead.
 *
 * Sending never throws: callers such as "forgot password" must answer the
 * same way whether or not a message went out.
 */
@Injectable()
export class DeliveryService {
  private readonly logger = new Logger("Delivery");
  private readonly mail: MailConfiguration;
  private readonly transport?: Transporter;
  private readonly isProduction = process.env.NODE_ENV === "production";

  constructor(config: ConfigService) {
    this.mail = config.getOrThrow<MailConfiguration>("mail");
    if (this.mail.host) {
      this.transport = createTransport({
        host: this.mail.host,
        port: this.mail.port,
        secure: this.mail.secure,
        requireTLS: !this.mail.secure,
        auth: this.mail.user
          ? { user: this.mail.user, pass: this.mail.password }
          : undefined,
      });
    }
  }

  get emailConfigured() {
    return Boolean(this.transport);
  }

  /** Sends in the background so response times don't depend on SMTP. */
  queueEmail(message: OutgoingEmail): void {
    void this.sendEmail(message);
  }

  queueSms(message: OutgoingSms): void {
    void this.sendSms(message);
  }

  async sendEmail(message: OutgoingEmail): Promise<boolean> {
    if (!this.transport) {
      if (this.isProduction) {
        this.logger.error("Email not sent: SMTP is not configured.");
        return false;
      }
      this.logger.warn(
        "[dev email, SMTP not configured] To: " +
          message.to +
          " | " +
          message.subject +
          " | " +
          message.text,
      );
      return true;
    }
    try {
      await this.transport.sendMail({ from: this.mail.from, ...message });
      return true;
    } catch (error) {
      this.logger.error(
        "Email to " + message.to + " failed.",
        error instanceof Error ? error.message : undefined,
      );
      return false;
    }
  }

  /**
   * Sends one email and says exactly what happened, for callers that retry
   * and record failures (the CRM's email queue). Never throws.
   */
  async deliverEmail(message: RichEmail): Promise<DeliveryResult> {
    if (!this.transport) {
      if (this.isProduction) {
        this.logger.error("Email not sent: SMTP is not configured.");
        return {
          sent: false,
          logged: false,
          permanent: false,
          error: "Email sending is not configured.",
        };
      }
      this.logger.warn(
        "[dev email, SMTP not configured] From: " +
          (message.from || this.mail.from) +
          " | To: " +
          message.to +
          " | " +
          message.subject +
          " | " +
          message.text,
      );
      return { sent: true, logged: true, permanent: false };
    }
    try {
      await this.transport.sendMail({
        from: message.from || this.mail.from,
        to: message.to,
        replyTo: message.replyTo || undefined,
        subject: message.subject,
        text: message.text,
        html: message.html,
        headers: message.headers,
      });
      return { sent: true, logged: false, permanent: false };
    } catch (error) {
      const code = Number((error as { responseCode?: number }).responseCode);
      const permanent = code >= 500 && code < 600;
      // The reason only: the address stays out of the log.
      const reason = (
        (Number.isFinite(code) ? "SMTP " + code + ": " : "") +
        (error instanceof Error ? error.message : "unknown error")
      ).slice(0, 500);
      this.logger.error("An email could not be sent. " + reason);
      return { sent: false, logged: false, permanent, error: reason };
    }
  }

  // An SMS provider has not been chosen yet. Add it here when it is.
  async sendSms(message: OutgoingSms): Promise<boolean> {
    if (this.isProduction) {
      this.logger.error("SMS not sent: no SMS provider is configured.");
      return false;
    }
    this.logger.warn(
      "[dev SMS, no provider configured] To: " +
        message.to +
        " | " +
        message.text,
    );
    return true;
  }
}
