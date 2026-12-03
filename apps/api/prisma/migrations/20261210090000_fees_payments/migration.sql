-- CreateTable
CREATE TABLE "FeeSettings" (
    "schoolId" UUID NOT NULL,
    "invoiceCounter" INTEGER NOT NULL DEFAULT 0,
    "receiptCounter" INTEGER NOT NULL DEFAULT 0,
    "gatewayEnabled" BOOLEAN NOT NULL DEFAULT false,
    "gatewayMode" VARCHAR(4) NOT NULL DEFAULT 'test',
    "keyId" VARCHAR(40) NOT NULL DEFAULT '',
    "keySecret" TEXT,
    "webhookSecret" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FeeSettings_pkey" PRIMARY KEY ("schoolId")
);

-- CreateTable
CREATE TABLE "FeeItem" (
    "schoolId" UUID NOT NULL,
    "id" VARCHAR(120) NOT NULL,
    "academicYearId" UUID NOT NULL,
    "grade" VARCHAR(80) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "amount" INTEGER NOT NULL,
    "dueOn" DATE NOT NULL,
    "installments" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FeeItem_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "FeeInvoice" (
    "schoolId" UUID NOT NULL,
    "id" VARCHAR(120) NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "studentMembershipId" UUID NOT NULL,
    "feeId" VARCHAR(120) NOT NULL,
    "installment" INTEGER,
    "amount" INTEGER NOT NULL,
    "issuedOn" DATE NOT NULL,
    "dueOn" DATE NOT NULL,
    "cancelled" BOOLEAN NOT NULL DEFAULT false,
    "concessionAmount" INTEGER,
    "concessionReason" VARCHAR(200),
    "concessionOn" DATE,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FeeInvoice_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "FeePayment" (
    "schoolId" UUID NOT NULL,
    "id" VARCHAR(120) NOT NULL,
    "receipt" VARCHAR(40) NOT NULL,
    "invoiceId" VARCHAR(120) NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" VARCHAR(16) NOT NULL,
    "paidOn" DATE NOT NULL,
    "reference" VARCHAR(200) NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "provider" VARCHAR(10) NOT NULL DEFAULT '',
    "razorpayOrderId" VARCHAR(64) NOT NULL DEFAULT '',
    "razorpayPaymentId" VARCHAR(64),
    "razorpaySignature" VARCHAR(256) NOT NULL DEFAULT '',
    "refundDue" INTEGER,
    "refundedOn" DATE,
    "recordedByMembershipId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FeePayment_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "FeeReminder" (
    "schoolId" UUID NOT NULL,
    "id" VARCHAR(120) NOT NULL,
    "invoiceId" VARCHAR(120) NOT NULL,
    "sentOn" DATE NOT NULL,
    "channel" VARCHAR(10) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeeReminder_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "PaymentOrder" (
    "schoolId" UUID NOT NULL,
    "id" VARCHAR(64) NOT NULL,
    "invoiceId" VARCHAR(120) NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'created',
    "keyId" VARCHAR(40) NOT NULL,
    "createdByMembershipId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PaymentOrder_pkey" PRIMARY KEY ("schoolId","id")
);

-- CreateTable
CREATE TABLE "PaymentWebhookEvent" (
    "schoolId" UUID NOT NULL,
    "eventId" VARCHAR(64) NOT NULL,
    "event" VARCHAR(40) NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentWebhookEvent_pkey" PRIMARY KEY ("schoolId","eventId")
);

-- CreateIndex
CREATE INDEX "FeeInvoice_schoolId_studentMembershipId_idx" ON "FeeInvoice"("schoolId", "studentMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "FeeInvoice_schoolId_number_key" ON "FeeInvoice"("schoolId", "number");

-- CreateIndex
CREATE INDEX "FeePayment_schoolId_invoiceId_idx" ON "FeePayment"("schoolId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "FeePayment_schoolId_receipt_key" ON "FeePayment"("schoolId", "receipt");

-- CreateIndex
CREATE UNIQUE INDEX "FeePayment_schoolId_razorpayPaymentId_key" ON "FeePayment"("schoolId", "razorpayPaymentId");

-- AddForeignKey
ALTER TABLE "FeeSettings" ADD CONSTRAINT "FeeSettings_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FeeItem" ADD CONSTRAINT "FeeItem_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FeeItem" ADD CONSTRAINT "FeeItem_schoolId_academicYearId_fkey" FOREIGN KEY ("schoolId", "academicYearId") REFERENCES "AcademicYear"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FeeInvoice" ADD CONSTRAINT "FeeInvoice_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FeeInvoice" ADD CONSTRAINT "FeeInvoice_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FeeInvoice" ADD CONSTRAINT "FeeInvoice_schoolId_feeId_fkey" FOREIGN KEY ("schoolId", "feeId") REFERENCES "FeeItem"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_schoolId_invoiceId_fkey" FOREIGN KEY ("schoolId", "invoiceId") REFERENCES "FeeInvoice"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_schoolId_recordedByMembershipId_fkey" FOREIGN KEY ("schoolId", "recordedByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FeeReminder" ADD CONSTRAINT "FeeReminder_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FeeReminder" ADD CONSTRAINT "FeeReminder_schoolId_invoiceId_fkey" FOREIGN KEY ("schoolId", "invoiceId") REFERENCES "FeeInvoice"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaymentOrder" ADD CONSTRAINT "PaymentOrder_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaymentOrder" ADD CONSTRAINT "PaymentOrder_schoolId_invoiceId_fkey" FOREIGN KEY ("schoolId", "invoiceId") REFERENCES "FeeInvoice"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaymentOrder" ADD CONSTRAINT "PaymentOrder_schoolId_createdByMembershipId_fkey" FOREIGN KEY ("schoolId", "createdByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PaymentWebhookEvent" ADD CONSTRAINT "PaymentWebhookEvent_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- LMS rules held by the database (fee-model.ts). Amounts are whole rupees.
ALTER TABLE "FeeSettings" ADD CONSTRAINT "FeeSettings_check"
  CHECK ("gatewayMode" IN ('test', 'live') AND "invoiceCounter" >= 0 AND "receiptCounter" >= 0
    AND (NOT "gatewayEnabled" OR ("keyId" <> '' AND "keySecret" IS NOT NULL AND "webhookSecret" IS NOT NULL)));
ALTER TABLE "FeeItem" ADD CONSTRAINT "FeeItem_check"
  CHECK ("amount" > 0 AND "amount" <= 10000000
    AND ("installments" IS NULL OR jsonb_typeof("installments") = 'array'));
ALTER TABLE "FeeInvoice" ADD CONSTRAINT "FeeInvoice_check"
  CHECK ("amount" > 0 AND ("installment" IS NULL OR "installment" BETWEEN 1 AND 12)
    AND ("concessionAmount" IS NULL OR ("concessionAmount" > 0 AND "concessionAmount" <= "amount"
      AND "concessionReason" IS NOT NULL AND "concessionOn" IS NOT NULL)));
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_check"
  CHECK ("amount" > 0
    AND "method" IN ('Cash', 'Cheque', 'Bank transfer', 'UPI', 'Online')
    AND "status" IN ('Recorded', 'Simulated', 'Captured')
    AND ("status" <> 'Captured' OR ("provider" = 'razorpay' AND "razorpayPaymentId" IS NOT NULL))
    AND ("refundDue" IS NULL OR ("refundDue" > 0 AND "refundDue" <= "amount"))
    AND ("refundedOn" IS NULL OR "refundDue" IS NOT NULL));
ALTER TABLE "FeeReminder" ADD CONSTRAINT "FeeReminder_channel_check"
  CHECK ("channel" IN ('In-app', 'Email', 'SMS', 'WhatsApp'));
ALTER TABLE "PaymentOrder" ADD CONSTRAINT "PaymentOrder_check"
  CHECK ("amount" > 0 AND "status" IN ('created', 'paid'));

-- A student is billed once per fee (and installment) unless that invoice is cancelled.
CREATE UNIQUE INDEX "FeeInvoice_one_live_per_part" ON "FeeInvoice"
  ("schoolId", "feeId", COALESCE("installment", 0), "studentMembershipId") WHERE NOT "cancelled";

-- Financial record retention: payments and invoices are never deleted, and a
-- payment's money facts never change (only a refund can be marked settled).
CREATE OR REPLACE FUNCTION acadmaxis_fee_payment_retention() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'FeePayment records are kept for financial retention';
  END IF;
  IF NEW."amount" IS DISTINCT FROM OLD."amount"
    OR NEW."invoiceId" IS DISTINCT FROM OLD."invoiceId"
    OR NEW."receipt" IS DISTINCT FROM OLD."receipt"
    OR NEW."method" IS DISTINCT FROM OLD."method"
    OR NEW."paidOn" IS DISTINCT FROM OLD."paidOn"
    OR NEW."status" IS DISTINCT FROM OLD."status"
    OR NEW."razorpayPaymentId" IS DISTINCT FROM OLD."razorpayPaymentId"
    OR NEW."refundDue" IS DISTINCT FROM OLD."refundDue" THEN
    RAISE EXCEPTION 'A recorded payment can''t be changed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION acadmaxis_fee_invoice_retention() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'FeeInvoice records are kept for financial retention';
  END IF;
  IF NEW."amount" IS DISTINCT FROM OLD."amount"
    OR NEW."number" IS DISTINCT FROM OLD."number"
    OR NEW."studentMembershipId" IS DISTINCT FROM OLD."studentMembershipId"
    OR (OLD."cancelled" AND NOT NEW."cancelled") THEN
    RAISE EXCEPTION 'An issued invoice can''t be changed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER retain_feepayment BEFORE UPDATE OR DELETE ON "FeePayment"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_fee_payment_retention();
CREATE TRIGGER retain_feeinvoice BEFORE UPDATE OR DELETE ON "FeeInvoice"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_fee_invoice_retention();

-- Extend the audit trail to fees. FeeSettings (encrypted secrets) is audited
-- by the API instead, so no secret reaches the audit table.
CREATE TRIGGER audit_feeitem AFTER INSERT OR UPDATE OR DELETE ON "FeeItem"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_feeinvoice AFTER INSERT OR UPDATE OR DELETE ON "FeeInvoice"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_feepayment AFTER INSERT OR UPDATE OR DELETE ON "FeePayment"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
