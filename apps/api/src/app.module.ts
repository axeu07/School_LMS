import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { resolve } from "node:path";
import { apiConfig } from "./config/api.config";
import { authConfig, type AuthConfiguration } from "./config/auth.config";
import { AccessModule } from "./common/access/access.module";
import { accountTracker, ipTracker } from "./common/security/request-tracking";
import { mailConfig } from "./config/mail.config";
import { AuditController } from "./common/audit.controller";
import { AuditModule } from "./common/audit.service";
import { OfflineModule } from "./common/offline/offline.interceptor";
import { HealthController } from "./common/health.controller";
import { DatabaseModule } from "./database/database.module";
import { AuthModule } from "./modules/auth/auth.module";
import { AccessTokenGuard, PermissionsGuard } from "./modules/auth/guards";
import { InstitutionsModule } from "./modules/institutions/institutions.module";
import { PlatformModule } from "./modules/platform/platform.module";
import { AcademicsModule } from "./modules/academics/academics.module";
import { AssignmentsModule } from "./modules/assignments/assignments.module";
import { AttendanceModule } from "./modules/attendance/attendance.module";
import { CommunicationModule } from "./modules/communication/communication.module";
import { LearningModule } from "./modules/learning/learning.module";
import { FeesModule } from "./modules/fees/fees.module";
// 4B.2 daily diary
import { DiaryModule } from "./modules/diary/diary.module";
// 4B.3 health and 4B.5 emergency
import { HealthModule } from "./modules/health/health.module";
import { EmergencyModule } from "./modules/emergency/emergency.module";
// 4B.4 pickup, 4B.6 transport
import { PickupModule } from "./modules/pickup/pickup.module";
import { TransportModule } from "./modules/transport/transport.module";
import { AlumniModule } from "./modules/alumni/alumni.module";
import { StaffModule } from "./modules/staff/staff.module";
import { VendorsModule } from "./modules/vendors/vendors.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        resolve(__dirname, "../.env.local"),
        resolve(__dirname, "../.env"),
      ],
      load: [apiConfig, authConfig, mailConfig],
    }),
    // "default": 120 requests a minute per signed-in user (or per IP and
    // account for sign-in attempts); auth routes set stricter limits.
    // "ip": a ceiling for each network address, shared by everyone behind it.
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          name: "default",
          ttl: 60_000,
          limit: 120,
          getTracker: accountTracker(
            config.getOrThrow<AuthConfiguration>("auth").secret,
          ),
        },
        { name: "ip", ttl: 60_000, limit: 1_200, getTracker: ipTracker },
      ],
    }),
    DatabaseModule,
    AuditModule,
    AccessModule,
    // Changes made offline: saved once, with the time they were made
    OfflineModule,
    AuthModule,
    InstitutionsModule,
    PlatformModule,
    AcademicsModule,
    AttendanceModule,
    AssignmentsModule,
    LearningModule,
    CommunicationModule,
    FeesModule,
    // 4B.2 daily diary
    DiaryModule,
    // 4B.3 health and 4B.5 emergency
    HealthModule,
    EmergencyModule,
    // 4B.4 pickup, 4B.6 transport
    PickupModule,
    TransportModule,
    AlumniModule,
    // Support staff: profile, attendance and payroll
    StaffModule,
    // Vendors: orders and the live chat with the school office
    VendorsModule,
  ],
  controllers: [HealthController, AuditController],
  providers: [
    // Order matters: rate limit, then sign-in, then permissions.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AccessTokenGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
