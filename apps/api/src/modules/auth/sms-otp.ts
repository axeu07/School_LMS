import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";

/**
 * Texted codes through MSG91's OTP widget, the same way HRintel does it.
 * MSG91 makes the code, texts it and checks it: the code itself never
 * reaches this server. We keep MSG91's request id (reqId) on our own
 * one-time-code row, so our limits (resend wait, tries, expiry) still apply.
 *
 * On when SMS_PROVIDER=msg91 with MSG91_AUTHKEY and MSG91_WIDGET_ID set.
 * MSG91_API_BASE is for tests only. Docs: https://docs.msg91.com/otp-widget
 *
 * When MSG91 fails we answer 503 and never let anyone in without a code.
 */
@Injectable()
export class SmsOtpService {
  private readonly logger = new Logger("SmsOtp");

  get enabled(): boolean {
    return (
      process.env.SMS_PROVIDER?.trim() === "msg91" &&
      Boolean(process.env.MSG91_AUTHKEY?.trim()) &&
      Boolean(process.env.MSG91_WIDGET_ID?.trim())
    );
  }

  /** Texts a new code to an E.164 number; returns MSG91's request id. */
  async send(phone: string): Promise<string> {
    const answer = await this.call("sendOtp", {
      identifier: phone.replace(/^\+/, ""),
    });
    const reqId = String(answer.data.message ?? answer.data.reqId ?? "");
    if (!answer.ok || !reqId || reqId.length > 64) {
      this.logger.error("MSG91 sendOtp failed: " + answer.summary);
      throw this.unavailable();
    }
    return reqId;
  }

  /** True when the code is right, false when it's wrong. Throws if MSG91 fails. */
  async verify(reqId: string, code: string): Promise<boolean> {
    const answer = await this.call("verifyOtp", { reqId, otp: code });
    if (answer.ok) return true;
    // A wrong code: HTTP 200 {"type":"error","code":705,"message":"invalid otp"}
    // (seen on HRintel's widget, 5 Nov 2026). Anything else is MSG91's fault
    // and must not count as a wrong try.
    const message = String(answer.data.message ?? "");
    if (answer.data.code === 705 || /invalid otp/i.test(message)) return false;
    this.logger.error("MSG91 verifyOtp failed: " + answer.summary);
    throw this.unavailable();
  }

  private async call(path: string, body: Record<string, string>) {
    const base = (
      process.env.MSG91_API_BASE?.trim() || "https://api.msg91.com/api/v5"
    ).replace(/\/+$/, "");
    try {
      const response = await fetch(base + "/widget/" + path, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authkey: process.env.MSG91_AUTHKEY!.trim(),
        },
        body: JSON.stringify({
          widgetId: process.env.MSG91_WIDGET_ID!.trim(),
          ...body,
        }),
        signal: AbortSignal.timeout(12_000),
      });
      const data = (await response.json().catch(() => ({}))) as {
        type?: string;
        code?: number;
        message?: unknown;
        reqId?: unknown;
      };
      return {
        ok: response.ok && data.type === "success",
        data,
        // Status and MSG91's error code only: never the code or the number.
        summary: "HTTP " + response.status + " " + (data.code ?? data.type),
      };
    } catch (error) {
      this.logger.error(
        "MSG91 " + path + " unreachable: " + (error as Error).name,
      );
      throw this.unavailable();
    }
  }

  private unavailable() {
    return new ServiceUnavailableException(
      "We couldn't send or check the code right now. Please try again in a few minutes.",
    );
  }
}
