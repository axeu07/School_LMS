-- Phase 4 (approved 30 Nov 2026): a refund of a gateway excess is recorded
-- with its amount (always the full refund due) and transaction reference,
-- and can't be changed afterwards. Additive only.

-- AlterTable
ALTER TABLE "FeePayment" ADD COLUMN "refundedAmount" INTEGER,
ADD COLUMN "refundReference" VARCHAR(100);

ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_refund_check"
  CHECK (("refundedOn" IS NULL AND "refundedAmount" IS NULL AND "refundReference" IS NULL)
    OR ("refundedOn" IS NOT NULL AND "refundedAmount" = "refundDue"
      AND "refundReference" IS NOT NULL AND btrim("refundReference") <> ''));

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
  IF OLD."refundedOn" IS NOT NULL AND (
       NEW."refundedOn" IS DISTINCT FROM OLD."refundedOn"
    OR NEW."refundedAmount" IS DISTINCT FROM OLD."refundedAmount"
    OR NEW."refundReference" IS DISTINCT FROM OLD."refundReference") THEN
    RAISE EXCEPTION 'A recorded refund can''t be changed';
  END IF;
  RETURN NEW;
END;
$$;
