import { Controller, Get, Post, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ApplicationsService } from './applications.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('applications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('applications')
export class ApplicationsController {
  constructor(private applicationsService: ApplicationsService) {}

  @Post()
  @Roles(UserRole.FARMER)
  submit(@Body() body: { programmeId: string; notes?: string }, @CurrentUser() user: any) {
    return this.applicationsService.submit(user.farmerId || user.id, body.programmeId, body.notes);
  }

  @Get()
  @Roles(UserRole.OFFICER, UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.AUDITOR, UserRole.SUPER_ADMIN)
  findAll(@Query() query: any) { return this.applicationsService.findAll(query); }

  @Get(':id')
  @Roles(UserRole.OFFICER, UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.AUDITOR, UserRole.SUPER_ADMIN, UserRole.FARMER)
  findOne(@Param('id') id: string) { return this.applicationsService.findById(id); }

  @Post(':id/reviews')
  @Roles(UserRole.OFFICER, UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.SUPER_ADMIN)
  createReview(@Param('id') id: string, @Body() body: { recommendation: string; notes?: string }, @CurrentUser() user: any) {
    return this.applicationsService.createReview(id, user.id, body.recommendation, body.notes);
  }

  @Post(':id/decisions')
  @Roles(UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.SUPER_ADMIN)
  createDecision(@Param('id') id: string, @Body() body: { decision: 'APPROVED' | 'REJECTED'; reason?: string }, @CurrentUser() user: any) {
    return this.applicationsService.createDecision(id, user.id, body.decision, body.reason);
  }
}
