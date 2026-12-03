import { Controller, Get, Patch, Post, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { UsersService } from './users.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole, AccountStatus } from '@prisma/client';

@ApiTags('users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('users')
export class UsersController {
  constructor(private usersService: UsersService) {}

  @Get()
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN)
  findAll(@Query() query: any) { return this.usersService.findAll(query); }

  @Get(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN)
  findOne(@Param('id') id: string) { return this.usersService.findById(id); }

  @Patch(':id/status')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN)
  updateStatus(@Param('id') id: string, @Body('status') status: AccountStatus) {
    return this.usersService.updateStatus(id, status);
  }

  @Post(':id/reset-password')
  @Roles(UserRole.SUPER_ADMIN)
  resetPassword(@Param('id') id: string) { return this.usersService.resetPassword(id); }
}
