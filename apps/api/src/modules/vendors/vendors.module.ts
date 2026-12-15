import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  Post,
  Put,
  Query,
  Req,
  Sse,
} from "@nestjs/common";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import type { Request } from "express";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import { CurrentAuth, SchoolSession } from "../auth/decorators";
import { AcademicsModule } from "../academics/academics.module";
import { VendorLive } from "./vendor-live";
import { orderStatuses, type OrderStatus } from "./vendor-rules";
import { VendorsService } from "./vendors.service";

class VendorDto {
  @IsOptional() @IsString() @MaxLength(40) id?: string;
  @IsString() @MaxLength(120) company!: string;
  @IsString() @MaxLength(60) category!: string;
  @IsString() @MaxLength(80) name!: string;
  @IsString() @MaxLength(254) email!: string;
  @IsOptional() @IsString() @MaxLength(24) phone?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsString() @MaxLength(20) gstin?: string;
  @IsBoolean() active!: boolean;
}

class OrderItemDto {
  @IsString() @MaxLength(120) name!: string;
  @IsInt() quantity!: number;
  @IsOptional() @IsString() @MaxLength(20) unit?: string;
  @IsOptional() @IsInt() unitPrice?: number;
}

class OrderDto {
  @IsString() @MaxLength(40) vendor!: string;
  @IsString() @MaxLength(120) title!: string;
  @IsOptional() @IsString() @MaxLength(60) category?: string;
  @IsOptional() @IsString() @MaxLength(60) forClass?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsOptional() @IsString() @MaxLength(10) expectedOn?: string;
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];
}

class MoveDto {
  @IsIn(orderStatuses) status!: OrderStatus;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

class MessageDto {
  @IsString() @MaxLength(2000) body!: string;
  @IsOptional() @IsString() @MaxLength(40) order?: string;
}

class MessagesQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) before?: number;
}

/**
 * Vendors, their orders and the chat with the school office
 * (vendors.service.ts). Which side the caller is on, and what it may do, is
 * decided in the service.
 */
@Controller("school/vendors")
export class VendorsController {
  constructor(private readonly vendors: VendorsService) {}

  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext) {
    return this.vendors.view(auth);
  }

  /** Unread messages and changed orders, for the bell and the menu. */
  @SchoolSession()
  @Get("alerts")
  alerts(@CurrentAuth() auth: AuthContext) {
    return this.vendors.alerts(auth);
  }

  /** Live updates (server-sent events) for the open page. */
  @SchoolSession()
  @Sse("stream")
  stream(@CurrentAuth() auth: AuthContext) {
    return this.vendors.listen(auth);
  }

  /** Adds a vendor, or edits one when `id` is given. */
  @SchoolSession()
  @Put("members")
  save(
    @CurrentAuth() auth: AuthContext,
    @Body() body: VendorDto,
    @Req() request: Request,
  ) {
    return this.vendors.save(auth, body, requestMeta(request));
  }

  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post("orders")
  place(
    @CurrentAuth() auth: AuthContext,
    @Body() body: OrderDto,
    @Req() request: Request,
  ) {
    return this.vendors.place(auth, body, requestMeta(request));
  }

  @SchoolSession()
  @Get("orders/:id")
  detail(@CurrentAuth() auth: AuthContext, @Param("id") id: string) {
    return this.vendors.detail(auth, id);
  }

  /** Either side moves the order on; returns the order. */
  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post("orders/:id/status")
  move(
    @CurrentAuth() auth: AuthContext,
    @Param("id") id: string,
    @Body() body: MoveDto,
    @Req() request: Request,
  ) {
    return this.vendors.move(auth, id, body, requestMeta(request));
  }

  @SchoolSession()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post("orders/:id/seen")
  seen(@CurrentAuth() auth: AuthContext, @Param("id") id: string) {
    return this.vendors.seen(auth, id);
  }

  @SchoolSession()
  @Get("threads/:vendor")
  messages(
    @CurrentAuth() auth: AuthContext,
    @Param("vendor") vendor: string,
    @Query() query: MessagesQueryDto,
  ) {
    return this.vendors.messages(auth, vendor, query.before);
  }

  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post("threads/:vendor")
  send(
    @CurrentAuth() auth: AuthContext,
    @Param("vendor") vendor: string,
    @Body() body: MessageDto,
    @Req() request: Request,
  ) {
    return this.vendors.send(auth, vendor, body, requestMeta(request));
  }

  @SchoolSession()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post("threads/:vendor/read")
  read(@CurrentAuth() auth: AuthContext, @Param("vendor") vendor: string) {
    return this.vendors.read(auth, vendor);
  }
}

@Module({
  imports: [AcademicsModule],
  controllers: [VendorsController],
  providers: [VendorsService, VendorLive],
})
export class VendorsModule {}
