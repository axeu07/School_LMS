import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AuditService } from "../../common/audit.service";
import { PrismaService } from "../../database/prisma.service";
import { AuthService } from "../auth/auth.service";
import type { AuthContext, RequestMeta } from "../auth/auth.types";
import { SessionsService } from "../auth/sessions.service";

/**
 * Super Admins, managed by the Platform Owner only. Every change asks for
 * the owner's password again and is audited.
 */
@Injectable()
export class PlatformAdminsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const users = await this.prisma.db.user.findMany({
      where: { platformRole: { not: null } },
      orderBy: { displayName: "asc" },
      select: {
        id: true,
        displayName: true,
        email: true,
        platformRole: true,
        isActive: true,
        passwordHash: true,
        lastSignInAt: true,
      },
    });
    return {
      admins: users.map(({ passwordHash, ...user }) => ({
        id: user.id,
        name: user.displayName,
        email: user.email,
        isOwner: user.platformRole === "PLATFORM_OWNER",
        isActive: user.isActive,
        invitePending: !passwordHash,
        lastSignInAt: user.lastSignInAt,
      })),
    };
  }

  async add(
    auth: AuthContext,
    input: { name: string; email: string; currentPassword: string },
    meta: RequestMeta,
  ) {
    await this.auth.reauthenticate(auth, input.currentPassword, meta);
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.db.user.findUnique({
      where: { email },
      select: { id: true, isActive: true, platformRole: true },
    });
    if (existing?.platformRole)
      throw new BadRequestException("This person is already a Super Admin.");
    if (existing && !existing.isActive)
      throw new BadRequestException(
        "This email belongs to a deactivated account. Use another email.",
      );
    const user = existing
      ? await this.prisma.db.user.update({
          where: { id: existing.id },
          data: { platformRole: "SUPER_ADMIN" },
          select: { id: true },
        })
      : await this.prisma.db.user.create({
          data: {
            email,
            displayName: input.name.trim(),
            platformRole: "SUPER_ADMIN",
          },
          select: { id: true },
        });
    const invite = await this.auth.invitePlatformAdmin(user.id, email);
    await this.audit.record({
      action: "platform.admin_added",
      userId: auth.userId,
      meta,
      detail: { adminId: user.id, email, invite },
    });
    return { id: user.id, invite };
  }

  async remove(
    auth: AuthContext,
    adminId: string,
    currentPassword: string,
    meta: RequestMeta,
  ) {
    await this.auth.reauthenticate(auth, currentPassword, meta);
    const admin = await this.prisma.db.user.findUnique({
      where: { id: adminId },
      select: { id: true, email: true, platformRole: true },
    });
    if (!admin?.platformRole)
      throw new NotFoundException("No such Super Admin.");
    if (admin.platformRole === "PLATFORM_OWNER")
      throw new BadRequestException("The Platform Owner can't be removed.");
    await this.prisma.db.user.update({
      where: { id: admin.id },
      data: { platformRole: null },
    });
    // End their platform sessions (including support sessions) now. School
    // sessions they hold as a staff member are unaffected.
    const platformSessions = await this.prisma.db.authSession.findMany({
      where: { userId: admin.id, schoolId: null, revokedAt: null },
      select: { id: true },
    });
    for (const session of platformSessions)
      await this.sessions.revoke(session.id);
    await this.audit.record({
      action: "platform.admin_removed",
      userId: auth.userId,
      meta,
      detail: { adminId: admin.id, email: admin.email },
    });
  }
}
