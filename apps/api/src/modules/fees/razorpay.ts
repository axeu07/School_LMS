import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/**
 * AES-256-GCM for each school's Razorpay secrets at rest (StudioDeck's
 * CryptoService pattern). The key comes from PAYMENT_CREDENTIALS_KEY, which
 * never leaves the API. Format: base64(iv).base64(tag).base64(ciphertext).
 */
@Injectable()
export class PaymentCredentials {
  constructor(private readonly config: ConfigService) {}

  private key() {
    const secret = this.config.get<string>("PAYMENT_CREDENTIALS_KEY") ?? "";
    if (secret.length < 32)
      throw new ServiceUnavailableException(
        "Online payments aren't set up on this server yet.",
      );
    return createHash("sha256").update(secret).digest();
  }

  encrypt(plain: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key(), iv);
    const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), body]
      .map((part) => part.toString("base64"))
      .join(".");
  }

  decrypt(stored: string) {
    const [iv, tag, body] = stored
      .split(".")
      .map((part) => Buffer.from(part, "base64"));
    const decipher = createDecipheriv("aes-256-gcm", this.key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString(
      "utf8",
    );
  }
}

/** Constant-time HMAC-SHA256 check, as Razorpay signs checkouts and webhooks. */
export function validSignature(
  payload: string | Buffer,
  signature: string,
  secret: string,
) {
  if (!secret || !/^[0-9a-f]{64}$/i.test(signature ?? "")) return false;
  const expected = createHmac("sha256", secret).update(payload).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

export type RazorpayKeys = { keyId: string; keySecret: string };
export type RazorpayPayment = {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: string;
};

/**
 * The few Razorpay REST calls the fee module needs, made with the school's
 * own keys so money settles to the school's account. Amounts are paise.
 * RAZORPAY_API_BASE only exists so the API tests can stand in for Razorpay.
 */
@Injectable()
export class RazorpayClient {
  private base() {
    return process.env.RAZORPAY_API_BASE || "https://api.razorpay.com/v1";
  }

  private async call<T>(keys: RazorpayKeys, path: string, body?: object) {
    let response: Response;
    try {
      response = await fetch(this.base() + path, {
        method: body ? "POST" : "GET",
        headers: {
          authorization:
            "Basic " +
            Buffer.from(keys.keyId + ":" + keys.keySecret).toString("base64"),
          ...(body ? { "content-type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new BadGatewayException("Razorpay couldn't be reached. Try again.");
    }
    if (!response.ok)
      throw new BadGatewayException(
        response.status === 401
          ? "Razorpay refused the school's keys. Check the gateway settings."
          : "Razorpay couldn't process this. Try again.",
      );
    return (await response.json()) as T;
  }

  createOrder(
    keys: RazorpayKeys,
    order: { amount: number; receipt: string; notes: Record<string, string> },
  ) {
    return this.call<{ id: string; amount: number; currency: string }>(
      keys,
      "/orders",
      { ...order, currency: "INR" },
    );
  }

  fetchPayment(keys: RazorpayKeys, paymentId: string) {
    return this.call<RazorpayPayment>(
      keys,
      "/payments/" + encodeURIComponent(paymentId),
    );
  }
}
