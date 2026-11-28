-- School-level module switches (custom client model) and the Platform Owner role. Additive only.

-- AlterEnum
ALTER TYPE "PlatformRole" ADD VALUE 'PLATFORM_OWNER';

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "moduleSwitches" JSONB;

