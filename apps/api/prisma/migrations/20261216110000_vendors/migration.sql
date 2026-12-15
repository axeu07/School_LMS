-- Vendors (books, uniforms, stationery…): the built-in Vendor role, the
-- company's details, orders with their status history, and the live chat
-- between the school office and each vendor.

-- CreateTable
CREATE TABLE "VendorProfile" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "company" VARCHAR(120) NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "address" VARCHAR(300) NOT NULL DEFAULT '',
    "gstin" VARCHAR(15) NOT NULL DEFAULT '',
    "lastMessageAt" TIMESTAMPTZ(3),
    "lastMessageText" VARCHAR(140) NOT NULL DEFAULT '',
    "lastMessageFromVendor" BOOLEAN NOT NULL DEFAULT false,
    "unreadBySchool" INTEGER NOT NULL DEFAULT 0,
    "unreadByVendor" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "VendorProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorOrder" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "vendorMembershipId" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "category" VARCHAR(60) NOT NULL DEFAULT '',
    "forClass" VARCHAR(60) NOT NULL DEFAULT '',
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "expectedOn" DATE,
    "status" VARCHAR(20) NOT NULL DEFAULT 'Placed',
    "total" INTEGER NOT NULL DEFAULT 0,
    "unseenBySchool" BOOLEAN NOT NULL DEFAULT false,
    "unseenByVendor" BOOLEAN NOT NULL DEFAULT true,
    "createdByMembershipId" UUID NOT NULL,
    "statusAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "VendorOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorOrderItem" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit" VARCHAR(20) NOT NULL DEFAULT '',
    "unitPrice" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "VendorOrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorOrderEvent" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "note" VARCHAR(300) NOT NULL DEFAULT '',
    "byVendor" BOOLEAN NOT NULL,
    "authorMembershipId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorOrderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorMessage" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "seq" SERIAL NOT NULL,
    "schoolId" UUID NOT NULL,
    "vendorMembershipId" UUID NOT NULL,
    "fromVendor" BOOLEAN NOT NULL,
    "senderMembershipId" UUID NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "orderId" UUID,
    "readAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VendorProfile_schoolId_id_key" ON "VendorProfile"("schoolId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "VendorProfile_schoolId_membershipId_key" ON "VendorProfile"("schoolId", "membershipId");

-- CreateIndex
CREATE INDEX "VendorOrder_schoolId_status_createdAt_idx" ON "VendorOrder"("schoolId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "VendorOrder_schoolId_vendorMembershipId_status_createdAt_idx" ON "VendorOrder"("schoolId", "vendorMembershipId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "VendorOrder_schoolId_unseenBySchool_idx" ON "VendorOrder"("schoolId", "unseenBySchool");

-- CreateIndex
CREATE UNIQUE INDEX "VendorOrder_schoolId_id_key" ON "VendorOrder"("schoolId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "VendorOrder_schoolId_number_key" ON "VendorOrder"("schoolId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "VendorOrderItem_schoolId_orderId_position_key" ON "VendorOrderItem"("schoolId", "orderId", "position");

-- CreateIndex
CREATE INDEX "VendorOrderEvent_schoolId_orderId_createdAt_idx" ON "VendorOrderEvent"("schoolId", "orderId", "createdAt");

-- CreateIndex
CREATE INDEX "VendorMessage_schoolId_vendorMembershipId_seq_idx" ON "VendorMessage"("schoolId", "vendorMembershipId", "seq");

-- AddForeignKey
ALTER TABLE "VendorProfile" ADD CONSTRAINT "VendorProfile_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "VendorProfile" ADD CONSTRAINT "VendorProfile_schoolId_membershipId_fkey" FOREIGN KEY ("schoolId", "membershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_schoolId_vendorMembershipId_fkey" FOREIGN KEY ("schoolId", "vendorMembershipId") REFERENCES "VendorProfile"("schoolId", "membershipId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_schoolId_createdByMembershipId_fkey" FOREIGN KEY ("schoolId", "createdByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "VendorOrderItem" ADD CONSTRAINT "VendorOrderItem_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "VendorOrderItem" ADD CONSTRAINT "VendorOrderItem_schoolId_orderId_fkey" FOREIGN KEY ("schoolId", "orderId") REFERENCES "VendorOrder"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "VendorOrderEvent" ADD CONSTRAINT "VendorOrderEvent_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "VendorOrderEvent" ADD CONSTRAINT "VendorOrderEvent_schoolId_orderId_fkey" FOREIGN KEY ("schoolId", "orderId") REFERENCES "VendorOrder"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "VendorOrderEvent" ADD CONSTRAINT "VendorOrderEvent_schoolId_authorMembershipId_fkey" FOREIGN KEY ("schoolId", "authorMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "VendorMessage" ADD CONSTRAINT "VendorMessage_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "VendorMessage" ADD CONSTRAINT "VendorMessage_schoolId_vendorMembershipId_fkey" FOREIGN KEY ("schoolId", "vendorMembershipId") REFERENCES "VendorProfile"("schoolId", "membershipId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "VendorMessage" ADD CONSTRAINT "VendorMessage_schoolId_senderMembershipId_fkey" FOREIGN KEY ("schoolId", "senderMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "VendorMessage" ADD CONSTRAINT "VendorMessage_schoolId_orderId_fkey" FOREIGN KEY ("schoolId", "orderId") REFERENCES "VendorOrder"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE "VendorProfile" ADD CONSTRAINT "VendorProfile_unread_check"
  CHECK ("unreadBySchool" >= 0 AND "unreadByVendor" >= 0);
ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_status_check"
  CHECK ("status" IN ('Placed', 'Accepted', 'Packed', 'Dispatched', 'Out for delivery',
                      'Delivered', 'Received', 'Declined', 'Cancelled', 'Refunded')
    AND "number" >= 1 AND "total" >= 0);
ALTER TABLE "VendorOrderItem" ADD CONSTRAINT "VendorOrderItem_amount_check"
  CHECK ("quantity" >= 1 AND "unitPrice" >= 0);

-- Vendor permissions and the built-in Vendor role for every school. School
-- Admins manage vendors; the Vendor role sees only its own orders and chat.
-- Custom roles get nothing new.
INSERT INTO "Permission" ("code", "description", "updatedAt") VALUES
  ('vendors.manage', 'Add vendors, place and track orders, and message vendors', CURRENT_TIMESTAMP),
  ('vendors.self', 'See and update your own orders, and message the school', CURRENT_TIMESTAMP)
  ON CONFLICT ("code") DO NOTHING;
ALTER TABLE "Role" DROP CONSTRAINT "Role_baseRole_check";
ALTER TABLE "Role" ADD CONSTRAINT "Role_baseRole_check"
  CHECK ("baseRole" IS NULL OR "baseRole" IN ('school-admin', 'teacher', 'staff', 'student', 'parent', 'vendor', 'alumni'));
INSERT INTO "Role" ("schoolId", "code", "name", "baseRole", "updatedAt")
  SELECT s."id", 'vendor', 'Vendor', 'vendor', CURRENT_TIMESTAMP FROM "School" s
  ON CONFLICT ("schoolId", "code") DO NOTHING;
INSERT INTO "RolePermission" ("schoolId", "roleId", "permissionId", "updatedAt")
  SELECT r."schoolId", r."id", p."id", CURRENT_TIMESTAMP
  FROM "Role" r JOIN "Permission" p ON
    (r."code" = 'school-admin' AND p."code" = 'vendors.manage')
    OR (r."code" = 'vendor' AND p."code" = 'vendors.self')
  ON CONFLICT ("schoolId", "roleId", "permissionId") DO NOTHING;
