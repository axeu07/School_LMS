import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";
import type { Request, Response } from "express";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import {
  CurrentAuth,
  Public,
  RequireModule,
  RequirePermissions,
  SchoolSession,
} from "../auth/decorators";
import { AcademicsModule } from "../academics/academics.module";
import { FeesService, type FeeChange } from "./fees.service";
import { feeReportCsv } from "./lms/fee-model";
import { PaymentsService } from "./payments.service";
import { PaymentCredentials, RazorpayClient } from "./razorpay";

class FeeChangesDto {
  @IsArray()
  @ArrayMaxSize(500)
  changes!: FeeChange[];
}

class GatewayDto {
  @IsBoolean()
  enabled!: boolean;

  @IsIn(["test", "live"])
  mode!: "test" | "live";

  @IsString()
  @MaxLength(40)
  keyId!: string;

  /** Omit to keep the saved secret; "" removes it. */
  @IsOptional()
  @IsString()
  @Matches(/^(|[A-Za-z0-9]{8,100})$/, {
    message: "Paste the key secret exactly as Razorpay shows it.",
  })
  keySecret?: string;

  @IsOptional()
  @IsString()
  @Matches(/^(|\S{8,200})$/, {
    message: "Enter the webhook secret (8 or more characters, no spaces).",
  })
  webhookSecret?: string;
}

class CheckoutDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,120}$/)
  invoice!: string;
}

class VerifyDto {
  @IsString()
  @Matches(/^order_[A-Za-z0-9]{6,40}$/)
  orderId!: string;

  @IsString()
  @Matches(/^pay_[A-Za-z0-9]{6,40}$/)
  paymentId!: string;

  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  signature!: string;
}

/** Where Razorpay should send this school's webhooks. */
function webhookUrl(request: Request, schoolId: string | null) {
  const base =
    process.env.API_PUBLIC_URL?.replace(/\/+$/, "") ||
    request.protocol + "://" + request.get("host") + "/api";
  return base + "/payments/razorpay/webhook/" + (schoolId ?? "");
}

/** Fee structure, invoices, payments, reminders and reports (fee-model.ts). */
@RequireModule("fees")
@Controller("school/fees")
export class FeesController {
  constructor(
    private readonly fees: FeesService,
    private readonly payments: PaymentsService,
  ) {}

  /** What this profile may see; checked in the service. */
  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext, @Req() request: Request) {
    return this.fees.view(auth, webhookUrl(request, auth.schoolId));
  }

  @RequirePermissions("fees.manage")
  @Post("changes")
  @HttpCode(HttpStatus.OK)
  apply(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: FeeChangesDto,
    @Req() request: Request,
  ) {
    return this.fees.apply(
      auth,
      dto.changes,
      requestMeta(request),
      webhookUrl(request, auth.schoolId),
    );
  }

  /** The collection report as JSON, or as a spreadsheet with ?format=csv. */
  @RequirePermissions("fees.read")
  @Get("report")
  async report(
    @CurrentAuth() auth: AuthContext,
    @Query("format") format: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const report = await this.fees.report(auth);
    if (format !== "csv") return report;
    response.setHeader("content-type", "text/csv; charset=utf-8");
    response.setHeader(
      "content-disposition",
      'attachment; filename="fee-report-' + report.date + '.csv"',
    );
    const { school, date, ...rest } = report;
    return feeReportCsv(rest, school, date);
  }

  /** Razorpay settings and the school's own secrets (stored encrypted). */
  @RequirePermissions("fees.manage")
  @Put("gateway")
  saveGateway(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: GatewayDto,
    @Req() request: Request,
  ) {
    return this.payments.saveGateway(
      auth,
      dto,
      requestMeta(request),
      webhookUrl(request, auth.schoolId),
    );
  }

  /** A parent opens Razorpay Checkout for an invoice's balance. */
  @RequirePermissions("fees.pay")
  @Post("checkout")
  @HttpCode(HttpStatus.OK)
  checkout(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CheckoutDto,
    @Req() request: Request,
  ) {
    return this.payments.checkout(auth, dto.invoice, requestMeta(request));
  }

  @RequirePermissions("fees.pay")
  @Post("checkout/verify")
  @HttpCode(HttpStatus.OK)
  verify(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: VerifyDto,
    @Req() request: Request,
  ) {
    return this.payments.verify(auth, dto, webhookUrl(request, auth.schoolId));
  }
}

/**
 * Razorpay's server-to-server webhook for one school. Public: the body
 * arrives raw (app.setup.ts) and is verified against the school's own
 * webhook secret before anything is read.
 */
@Controller("payments/razorpay")
export class RazorpayWebhookController {
  constructor(private readonly payments: PaymentsService) {}

  @Public()
  @Post("webhook/:schoolId")
  @HttpCode(HttpStatus.OK)
  webhook(
    @Param("schoolId", new ParseUUIDPipe()) schoolId: string,
    @Headers("x-razorpay-signature") signature: string | undefined,
    @Headers("x-razorpay-event-id") eventId: string | undefined,
    @Req() request: Request,
  ) {
    const raw = Buffer.isBuffer(request.body)
      ? request.body
      : Buffer.from(JSON.stringify(request.body ?? {}));
    return this.payments.webhook(schoolId, raw, signature ?? "", eventId);
  }
}

@Module({
  imports: [AcademicsModule],
  controllers: [FeesController, RazorpayWebhookController],
  providers: [FeesService, PaymentsService, PaymentCredentials, RazorpayClient],
  exports: [FeesService],
})
export class FeesModule {}
