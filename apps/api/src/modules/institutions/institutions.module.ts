import { Module } from "@nestjs/common";
import { BrandingService } from "./branding.service";
import {
  SchoolSettingsController,
  SchoolsController,
} from "./schools.controller";

@Module({
  controllers: [SchoolsController, SchoolSettingsController],
  providers: [BrandingService],
  exports: [BrandingService],
})
export class InstitutionsModule {}
