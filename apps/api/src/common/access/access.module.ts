import { Controller, Get, Global, Module } from "@nestjs/common";
import type { AuthContext } from "../../modules/auth/auth.types";
import { CurrentAuth, SchoolSession } from "../../modules/auth/decorators";
import { AccessPolicyService } from "./access-policy.service";

@Controller("me")
export class MeController {
  constructor(private readonly access: AccessPolicyService) {}

  /** A parent's linked children in the signed-in school. */
  @SchoolSession()
  @Get("children")
  async children(@CurrentAuth() auth: AuthContext) {
    return { children: await this.access.children(auth) };
  }
}

@Global()
@Module({
  controllers: [MeController],
  providers: [AccessPolicyService],
  exports: [AccessPolicyService],
})
export class AccessModule {}
