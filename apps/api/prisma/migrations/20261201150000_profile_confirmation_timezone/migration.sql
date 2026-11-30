-- AlterTable
ALTER TABLE "MembershipRole" ADD COLUMN     "confirmationRequestedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "timeZone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata';

-- AlterTable
ALTER TABLE "SchoolMembership" ADD COLUMN     "erasedAt" TIMESTAMPTZ(3);

