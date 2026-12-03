import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { VerificationsService } from './verifications.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('verifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('verifications')
export class VerificationsController {
  constructor(private verificationsService: VerificationsService) {}

  @Post()
  @Roles(UserRole.OFFICER, UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.SUPER_ADMIN)
  create(@Body() body: any, @CurrentUser() user: any) {
    return this.verificationsService.create(body.farmerId, user.id, body);
  }

  @Get()
  @Roles(UserRole.OFFICER, UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.AUDITOR, UserRole.SUPER_ADMIN)
  findAll(@Query() query: any) { return this.verificationsService.findAll(query); }

  @Get(':id')
  @Roles(UserRole.OFFICER, UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.AUDITOR, UserRole.SUPER_ADMIN)
  findOne(@Param('id') id: string) { return this.verificationsService.findById(id); }

  @Patch(':id')
  @Roles(UserRole.OFFICER, UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.SUPER_ADMIN)
  update(@Param('id') id: string, @Body() body: any) { return this.verificationsService.update(id, body); }
}
