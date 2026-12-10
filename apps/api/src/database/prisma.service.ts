import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { forSchool, type SchoolDb } from "../common/tenant/tenant-scope";

@Injectable()
export class PrismaService implements OnApplicationShutdown {
  private client?: PrismaClient;

  constructor(private readonly config: ConfigService) {}

  get isConfigured(): boolean {
    return Boolean(this.config.get<string>("DATABASE_URL")?.trim());
  }

  /** The Prisma client, created on first use. */
  get db(): PrismaClient {
    if (!this.client) {
      const connectionString = this.config.get<string>("DATABASE_URL")?.trim();
      if (!connectionString) {
        throw new Error("DATABASE_URL is missing.");
      }

      this.client = new PrismaClient({
        adapter: new PrismaPg({
          connectionString,
          connectionTimeoutMillis: 5_000,
          statement_timeout: 5_000,
        }),
      });
    }
    return this.client;
  }

  /** A client limited to one school (see common/tenant/tenant-scope.ts). */
  forSchool(schoolId: string): SchoolDb {
    return forSchool(this.db, schoolId);
  }

  /**
   * The school-scoped client for a request. Throws for a platform session,
   * which has no school to act in.
   */
  forRequest(auth: { schoolId: string | null }): SchoolDb {
    if (!auth.schoolId) throw new Error("This request has no school.");
    return this.forSchool(auth.schoolId);
  }

  async checkConnection(): Promise<void> {
    await this.db.$queryRaw`SELECT 1`;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.client?.$disconnect();
  }
}
