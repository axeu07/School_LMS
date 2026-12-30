-- MSG91 makes and texts phone codes: keep its request id on our code row.
ALTER TABLE "OneTimeCode" ADD COLUMN "providerRef" VARCHAR(64);
