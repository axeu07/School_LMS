import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Module,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { from, lastValueFrom, type Observable } from "rxjs";
import { PrismaService } from "../../database/prisma.service";
import type { AuthedRequest } from "../../modules/auth/auth.types";
import { runMadeAt } from "./made-at";
import { isOfflineRoute } from "./offline-routes";

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day = 86_400_000;
/** Older offline changes are refused: the person enters them again. */
export const maxOfflineDays = 14;
const keepDays = 30;
/** How long a first attempt may still be running when it is sent again. */
const runningMs = 60_000;

/**
 * Saves each change once, however often a device sends it. A lost connection
 * can hide the server's answer, so the device sends the change again with the
 * same ID (x-change-id) and gets `{ alreadySaved: true }` if it went through.
 *
 * x-made-at is when a change kept offline was really made (made-at.ts). A
 * time in the future counts as now. Neither header gives any extra access:
 * permissions and rules are checked as for every request.
 */
@Injectable()
export class OfflineInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const id = request.headers["x-change-id"];
    const auth = request.auth;
    if (typeof id !== "string" || !auth?.schoolId || !auth.membershipId)
      return next.handle();
    const path = request.path.replace(/^\/api/, "").replace(/\/$/, "");
    if (auth.support || !isOfflineRoute(request.method, path))
      return next.handle();
    if (!uuid.test(id)) throw new BadRequestException("Unknown change.");
    const madeAt = this.madeAt(request.headers["x-made-at"]);
    return from(
      this.once(auth.schoolId, auth.membershipId, id, path, madeAt, () => {
        const run = () => lastValueFrom(next.handle(), { defaultValue: null });
        return madeAt ? runMadeAt(madeAt, run) : run();
      }),
    );
  }

  private madeAt(header: unknown) {
    if (header === undefined) return null;
    const time = new Date(String(header)).getTime();
    if (Number.isNaN(time)) throw new BadRequestException("Unknown time.");
    if (Date.now() - time > maxOfflineDays * day)
      throw new BadRequestException(
        "This was saved offline more than " +
          maxOfflineDays +
          " days ago. Please enter it again.",
      );
    return new Date(Math.min(time, Date.now()));
  }

  private async once(
    schoolId: string,
    membershipId: string,
    id: string,
    route: string,
    madeAt: Date | null,
    run: () => Promise<unknown>,
  ) {
    const changes = this.prisma.db.offlineChange;
    const key = { schoolId_id: { schoolId, id } };
    const { count } = await changes.createMany({
      data: { schoolId, id, membershipId, route: route.slice(0, 200), madeAt },
      skipDuplicates: true,
    });
    if (!count) {
      const first = await changes.findUnique({ where: key });
      if (first && (first.membershipId !== membershipId || first.route !== route))
        throw new ConflictException("Unknown change.");
      if (first?.savedAt) return { alreadySaved: true };
      if (!first || Date.now() - first.createdAt.getTime() < runningMs)
        // 425 Too Early: the device tries again shortly.
        throw new HttpException("This change is still being saved.", 425);
      throw new ConflictException(
        "This may already have been saved. Check the record before you enter it again.",
      );
    }
    let result: unknown;
    try {
      result = await run();
    } catch (error) {
      // Nothing was saved, so the same change may be sent again.
      await changes.deleteMany({ where: { schoolId, id } });
      throw error;
    }
    await changes.update({ where: key, data: { savedAt: new Date() } });
    if (madeAt)
      await changes.deleteMany({
        where: {
          schoolId,
          createdAt: { lt: new Date(Date.now() - keepDays * day) },
        },
      });
    return result;
  }
}

@Module({
  providers: [{ provide: APP_INTERCEPTOR, useClass: OfflineInterceptor }],
})
export class OfflineModule {}
