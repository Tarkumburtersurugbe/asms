import { Controller, Get, Post, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { DistributionsService } from './distributions.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('distributions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class DistributionsController {
  constructor(private distributionsService: DistributionsService) {}

  @Post('distribution-batches')
  @Roles(UserRole.OFFICER, UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.SUPER_ADMIN)
  createBatch(@Body() body: any, @CurrentUser() user: any) {
    return this.distributionsService.createBatch({ ...body, createdBy: user.id });
  }

  @Get('distribution-batches')
  @Roles(UserRole.OFFICER, UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.AUDITOR, UserRole.SUPER_ADMIN)
  findBatches(@Query() query: any) { return this.distributionsService.findAllBatches(query); }

  @Get('distribution-batches/:id')
  @Roles(UserRole.OFFICER, UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.AUDITOR, UserRole.SUPER_ADMIN)
  findBatch(@Param('id') id: string) { return this.distributionsService.findBatchById(id); }

  @Post('distribution-batches/:id/complete')
  @Roles(UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.SUPER_ADMIN)
  completeBatch(@Param('id') id: string) { return this.distributionsService.completeBatch(id); }

  @Post('distributions')
  @Roles(UserRole.OFFICER, UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.SUPER_ADMIN)
  createRecord(@Body() body: any, @CurrentUser() user: any) {
    return this.distributionsService.createRecord({ ...body, officerId: user.id });
  }

  @Get('distributions')
  @Roles(UserRole.OFFICER, UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.AUDITOR, UserRole.SUPER_ADMIN)
  findDistributions(@Query() query: any) { return this.distributionsService.findAllRecords(query); }
}
