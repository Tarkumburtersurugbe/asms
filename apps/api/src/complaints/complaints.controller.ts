import { Controller, Get, Post, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ComplaintsService } from './complaints.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('complaints')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('complaints')
export class ComplaintsController {
  constructor(private complaintsService: ComplaintsService) {}

  @Post()
  @Roles(UserRole.FARMER, UserRole.OFFICER, UserRole.LGA_ADMIN)
  create(@Body() body: any, @CurrentUser() user: any) {
    return this.complaintsService.create({ ...body, farmerId: body.farmerId || user.id });
  }

  @Get()
  @Roles(UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.AUDITOR, UserRole.INVESTIGATOR, UserRole.SUPER_ADMIN)
  findAll(@Query() query: any) { return this.complaintsService.findAll(query); }

  @Get(':id')
  @Roles(UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.AUDITOR, UserRole.INVESTIGATOR, UserRole.SUPER_ADMIN, UserRole.FARMER)
  findOne(@Param('id') id: string) { return this.complaintsService.findById(id); }

  @Post(':id/assign')
  @Roles(UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.SUPER_ADMIN)
  assign(@Param('id') id: string, @Body() body: { investigatorId: string }, @CurrentUser() user: any) {
    return this.complaintsService.assign(id, body.investigatorId, user.id);
  }

  @Post(':id/actions')
  @Roles(UserRole.INVESTIGATOR, UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.SUPER_ADMIN)
  addAction(@Param('id') id: string, @Body() body: { actionType: string; notes: string }, @CurrentUser() user: any) {
    return this.complaintsService.addAction(id, user.id, body.actionType, body.notes);
  }

  @Post(':id/escalate')
  @Roles(UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.SUPER_ADMIN)
  escalate(@Param('id') id: string) { return this.complaintsService.escalate(id); }
}
