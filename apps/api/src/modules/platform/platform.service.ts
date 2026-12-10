import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AuditService } from "../../common/audit.service";
import { PrismaService } from "../../database/prisma.service";
import { Prisma } from "../../generated/prisma/client";
import { AuthService } from "../auth/auth.service";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import {
  permissionCatalog,
  roleNames,
  rolePermissions,
  schoolRoles,
} from "../auth/permissions";
import {
  brandingOf,
  defaultPrimary,
  normalizeBranding,
  type BrandingInput,
} from "../institutions/branding.rules";
import { BrandingService } from "../institutions/branding.service";
import type { CreateSchoolDto, UpdateSchoolDto } from "./platform.dto";
import {
  effectiveFeatures,
  featureCatalog,
  plans,
  readOverrides,
  type FeatureKey,
} from "./features";
import {
  dependencyProblems,
  enabledModules,
  moduleCatalog,
  productModules,
  readSwitches,
  switchesFor,
} from "./modules";
import {
  dashboards,
  effectiveExperience,
  productCatalog,
  productOf,
  readExperience,
  signInRoleKeys,
  type ExperienceChoices,
  type ProductType,
} from "./products";

/** Largest per-school configuration object, as JSON. */
const maxSettingsBytes = 16_000;

/**
 * Switches for exactly these modules at a school of this product (stored as
 * differences from its defaults). Refused, with the reason, when a module
 * would be on without a module it depends on.
 */
function checkModules(keys: string[], product: ProductType, before?: string[]) {
  for (const key of keys)
    if (!(key in moduleCatalog))
      throw new BadRequestException("Unknown module: " + key);
  const switches = switchesFor(keys, product);
  const problems = dependencyProblems(
    enabledModules(switches, product),
    before,
  );
  if (problems.length) throw new BadRequestException(problems.join(" "));
  return switches;
}

/**
 * Experience choices to store: only what differs from the product, so the
 * rest keeps following it. Null when nothing differs.
 */
function experienceFor(
  wanted: ExperienceChoices,
  product: ProductType,
): Prisma.InputJsonObject | typeof Prisma.DbNull {
  const defaults = productCatalog[product];
  const stored: Record<string, unknown> = {};
  if (wanted.signInRoles) {
    const roles = signInRoleKeys.filter((key) =>
      wanted.signInRoles!.includes(key),
    );
    if (roles.join() !== [...defaults.signInRoles].join())
      stored.signInRoles = roles;
  }
  if (wanted.dashboard && wanted.dashboard !== defaults.dashboard)
    stored.dashboard = wanted.dashboard;
  return Object.keys(stored).length
    ? (stored as Prisma.InputJsonObject)
    : Prisma.DbNull;
}

const schoolSelect = {
  id: true,
  slug: true,
  code: true,
  subdomain: true,
  name: true,
  location: true,
  logoUrl: true,
  theme: true,
  plan: true,
  status: true,
  isActive: true,
  featureOverrides: true,
  moduleSwitches: true,
  productType: true,
  experience: true,
  settings: true,
  createdAt: true,
} as const;
type SchoolRow = Prisma.SchoolGetPayload<{ select: typeof schoolSelect }>;

/** Super Admin management of schools. Every change is audited. */
@Injectable()
export class PlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly branding: BrandingService,
    private readonly audit: AuditService,
  ) {}

  catalog() {
    return {
      products: Object.fromEntries(
        Object.entries(productCatalog).map(([key, product]) => [
          key,
          {
            label: product.label,
            description: product.description,
            modules: productModules(key),
            signInRoles: product.signInRoles,
            dashboard: product.dashboard,
          },
        ]),
      ),
      dashboards,
      signInRoles: signInRoleKeys,
      modules: moduleCatalog,
      features: featureCatalog,
      plans: Object.fromEntries(
        Object.entries(plans).map(([code, plan]) => [code, plan]),
      ),
    };
  }

  async list() {
    const db = this.prisma.db;
    const [schools, counts, admins] = await Promise.all([
      db.school.findMany({ select: schoolSelect, orderBy: { name: "asc" } }),
      db.role.findMany({
        where: { code: { in: ["student", "teacher"] } },
        select: {
          schoolId: true,
          code: true,
          _count: {
            select: {
              memberships: {
                where: { isActive: true, membership: { isActive: true } },
              },
            },
          },
        },
      }),
      db.membershipRole.findMany({
        where: {
          isActive: true,
          role: { code: "school-admin" },
          membership: { isActive: true },
        },
        select: {
          schoolId: true,
          membership: {
            select: {
              user: {
                select: { displayName: true, email: true, passwordHash: true },
              },
            },
          },
        },
      }),
    ]);
    const count = (schoolId: string, code: string) =>
      counts.find((row) => row.schoolId === schoolId && row.code === code)
        ?._count.memberships ?? 0;
    return {
      schools: schools.map((school) => ({
        ...this.summary(school),
        students: count(school.id, "student"),
        teachers: count(school.id, "teacher"),
        admins: admins
          .filter((row) => row.schoolId === school.id)
          .map(({ membership: { user } }) => ({
            name: user.displayName,
            email: user.email,
            invitePending: !user.passwordHash,
          })),
      })),
    };
  }

  async create(dto: CreateSchoolDto, auth: AuthContext, meta: RequestMeta) {
    const brand = normalizeBranding({
      displayName: dto.name,
      tagline: dto.tagline ?? "",
      primary: dto.primary || defaultPrimary,
      logo: "",
      code: dto.code,
      subdomain: dto.subdomain,
      welcome: dto.welcome ?? "",
    });
    const email = dto.adminEmail.trim().toLowerCase();
    const productType = dto.productType ?? "school";
    const experience = experienceFor(
      { signInRoles: dto.signInRoles, dashboard: dto.dashboard },
      productType,
    );
    await this.branding.assertAvailable(brand.code, brand.subdomain);

    let created: { school: SchoolRow; userId: string };
    try {
      created = await this.prisma.db.$transaction(async (tx) => {
        const existing = await tx.user.findUnique({
          where: { email },
          select: { id: true, isActive: true },
        });
        if (existing && !existing.isActive)
          throw new BadRequestException(
            "This email belongs to a deactivated account. Use another email.",
          );
        const school = await tx.school.create({
          data: {
            slug: brand.subdomain,
            subdomain: brand.subdomain,
            code: brand.code,
            name: brand.displayName,
            location: dto.location?.trim() || null,
            ...(dto.plan ? { plan: dto.plan } : {}),
            status: dto.status,
            productType,
            experience,
            ...(dto.modules
              ? { moduleSwitches: checkModules(dto.modules, productType) }
              : {}),
            theme: {
              primary: brand.primary,
              tagline: brand.tagline,
              welcome: brand.welcome,
              subdomain: brand.subdomain,
            },
          },
          select: schoolSelect,
        });
        const adminRoleId = await this.provisionRoles(tx, school.id);
        const user =
          existing ??
          (await tx.user.create({
            data: { email, displayName: dto.adminName.trim() },
            select: { id: true },
          }));
        const membership = await tx.schoolMembership.create({
          data: { schoolId: school.id, userId: user.id },
          select: { id: true },
        });
        await tx.membershipRole.create({
          data: {
            schoolId: school.id,
            membershipId: membership.id,
            roleId: adminRoleId,
          },
        });
        return { school, userId: user.id };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        throw new ConflictException(
          "Another school already uses this code or subdomain.",
        );
      throw error;
    }

    const { school, userId } = created;
    const invite = await this.auth.inviteSchoolAdmin({
      userId,
      email,
      schoolId: school.id,
      schoolName: school.name,
      schoolCode: school.code,
      slug: school.slug,
    });
    await this.audit.record({
      action: "platform.school_created",
      ...auditActor(auth, meta),
      schoolId: school.id,
      detail: {
        code: school.code,
        plan: school.plan,
        status: school.status,
        productType: school.productType,
        modules: enabledModules(school.moduleSwitches, school.productType),
        experience: effectiveExperience(school.productType, school.experience),
        adminEmail: email,
        invite,
      },
    });
    return { school: this.summary(school), invite };
  }

  async update(
    id: string,
    dto: UpdateSchoolDto,
    auth: AuthContext,
    meta: RequestMeta,
  ) {
    const current = await this.prisma.db.school.findUnique({
      where: { id },
      select: schoolSelect,
    });
    if (!current) throw new NotFoundException("School not found.");

    let featureOverrides: Prisma.InputJsonObject | undefined;
    if (dto.features) {
      const next: Record<string, boolean> = {
        ...readOverrides(current.featureOverrides),
      };
      for (const [key, value] of Object.entries(dto.features)) {
        if (!(key in featureCatalog))
          throw new BadRequestException("Unknown feature: " + key);
        if (value === null) delete next[key];
        else if (typeof value === "boolean") next[key] = value;
        else throw new BadRequestException("Switch " + key + " on or off.");
      }
      featureOverrides = next;
    }
    // A product sets defaults only. Changing it keeps what the school's users
    // have now (stored as explicit choices), unless the Super Admin applies
    // the new product's defaults.
    const fromProduct = productOf(current.productType);
    const toProduct = dto.productType ?? fromProduct;
    const productChanged = toProduct !== fromProduct;
    const modulesNow = enabledModules(current.moduleSwitches, fromProduct);
    const experienceNow = effectiveExperience(fromProduct, current.experience);
    const base: { modules: string[]; experience: ExperienceChoices } =
      dto.applyDefaults
        ? { modules: productModules(toProduct), experience: {} }
        : productChanged
          ? { modules: modulesNow, experience: experienceNow }
          : {
              modules: modulesNow,
              experience: readExperience(current.experience),
            };
    const moduleSwitches =
      dto.modules || productChanged || dto.applyDefaults
        ? checkModules(dto.modules ?? base.modules, toProduct, modulesNow)
        : undefined;
    const experience =
      dto.signInRoles || dto.dashboard || productChanged || dto.applyDefaults
        ? experienceFor(
            {
              signInRoles: dto.signInRoles ?? base.experience.signInRoles,
              dashboard: dto.dashboard ?? base.experience.dashboard,
            },
            toProduct,
          )
        : undefined;
    if (dto.settings && JSON.stringify(dto.settings).length > maxSettingsBytes)
      throw new BadRequestException("This configuration is too large.");

    const updated = await this.prisma.db.school.update({
      where: { id },
      data: {
        ...(dto.location !== undefined
          ? { location: dto.location.trim() || null }
          : {}),
        ...(dto.plan ? { plan: dto.plan } : {}),
        ...(dto.status ? { status: dto.status } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(featureOverrides ? { featureOverrides } : {}),
        ...(productChanged ? { productType: toProduct } : {}),
        ...(moduleSwitches ? { moduleSwitches } : {}),
        ...(experience !== undefined ? { experience } : {}),
        ...(dto.settings
          ? { settings: dto.settings as Prisma.InputJsonObject }
          : {}),
      },
      select: schoolSelect,
    });
    // Suspending a school ends its sessions now, not at the next refresh.
    if (current.isActive && !updated.isActive)
      await this.prisma.db.authSession.updateMany({
        where: { schoolId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });

    const changed = (
      [
        "location",
        "plan",
        "status",
        "isActive",
        "productType",
        "moduleSwitches",
        "experience",
        "settings",
        "featureOverrides",
      ] as const
    ).filter(
      (key) => JSON.stringify(current[key]) !== JSON.stringify(updated[key]),
    );
    if (changed.length)
      await this.audit.record({
        action:
          current.isActive !== updated.isActive
            ? updated.isActive
              ? "platform.school_reactivated"
              : "platform.school_suspended"
            : "platform.school_updated",
        ...auditActor(auth, meta),
        schoolId: id,
        detail: {
          changed: [...changed],
          plan: updated.plan,
          status: updated.status,
          isActive: updated.isActive,
          productType: updated.productType,
          modules: enabledModules(updated.moduleSwitches, updated.productType),
          experience: effectiveExperience(
            updated.productType,
            updated.experience,
          ),
        },
      });
    return { school: this.summary(updated) };
  }

  updateBranding(
    id: string,
    input: BrandingInput,
    auth: AuthContext,
    meta: RequestMeta,
  ) {
    return this.branding.update(id, input, { userId: auth.userId, meta });
  }

  /** Sends a fresh invite to a School Admin who hasn't set a password. */
  async resendInvite(
    id: string,
    email: string,
    auth: AuthContext,
    meta: RequestMeta,
  ) {
    const value = email.trim().toLowerCase();
    const membership = await this.prisma.db.schoolMembership.findFirst({
      where: {
        schoolId: id,
        isActive: true,
        user: { email: value, isActive: true },
        roles: { some: { role: { code: "school-admin" } } },
      },
      select: {
        userId: true,
        school: { select: { name: true, code: true, slug: true } },
      },
    });
    if (!membership)
      throw new NotFoundException("No School Admin with that email here.");
    const invite = await this.auth.inviteSchoolAdmin({
      userId: membership.userId,
      email: value,
      schoolId: id,
      schoolName: membership.school.name,
      schoolCode: membership.school.code,
      slug: membership.school.slug,
    });
    await this.audit.record({
      action: "platform.invite_sent",
      ...auditActor(auth, meta),
      schoolId: id,
      detail: { email: value, invite },
    });
    return { invite };
  }

  /** The four built-in school roles with their default permissions. */
  private async provisionRoles(
    tx: Prisma.TransactionClient,
    schoolId: string,
  ): Promise<string> {
    await tx.permission.createMany({
      data: Object.entries(permissionCatalog).map(([code, description]) => ({
        code,
        description,
      })),
      skipDuplicates: true,
    });
    const permissions = await tx.permission.findMany({
      select: { id: true, code: true },
    });
    const idOf = new Map(permissions.map((row) => [row.code, row.id]));
    let adminRoleId = "";
    for (const code of schoolRoles) {
      const role = await tx.role.create({
        data: { schoolId, code, name: roleNames[code], baseRole: code },
        select: { id: true },
      });
      if (code === "school-admin") adminRoleId = role.id;
      await tx.rolePermission.createMany({
        data: rolePermissions[code].map((permission) => ({
          schoolId,
          roleId: role.id,
          permissionId: idOf.get(permission)!,
        })),
      });
    }
    return adminRoleId;
  }

  private summary(school: SchoolRow) {
    return {
      id: school.id,
      location: school.location ?? "",
      plan: school.plan,
      planName: plans[school.plan].name,
      status: school.status,
      isActive: school.isActive,
      productType: productOf(school.productType),
      productName: productCatalog[productOf(school.productType)].label,
      modules: enabledModules(school.moduleSwitches, school.productType),
      moduleSwitches: readSwitches(school.moduleSwitches),
      experience: effectiveExperience(school.productType, school.experience),
      experienceChoices: readExperience(school.experience),
      settings: (school.settings ?? {}) as Record<string, unknown>,
      features: effectiveFeatures(school.plan, school.featureOverrides),
      featureOverrides: readOverrides(school.featureOverrides) as Partial<
        Record<FeatureKey, boolean>
      >,
      createdAt: school.createdAt,
      branding: brandingOf(school),
    };
  }
}
