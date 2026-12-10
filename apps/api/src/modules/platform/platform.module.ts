import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { InstitutionsModule } from "../institutions/institutions.module";
import { PlatformController } from "./platform.controller";
import { PlatformAdminsService } from "./platform-admins.service";
import { PlatformService } from "./platform.service";

@Module({
  imports: [AuthModule, InstitutionsModule],
  controllers: [PlatformController],
  providers: [PlatformService, PlatformAdminsService],
})
export class PlatformModule {}
