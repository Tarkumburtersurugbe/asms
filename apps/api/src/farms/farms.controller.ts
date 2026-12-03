import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { FarmsService } from './farms.service';
import { CreateFarmDto } from './dto/create-farm.dto';
import { UpdateFarmDto } from './dto/update-farm.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('farms')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('farms')
export class FarmsController {
  constructor(private farmsService: FarmsService) {}

  @Post()
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN, UserRole.OFFICER)
  create(@Body() dto: CreateFarmDto) { return this.farmsService.create(dto); }

  @Get()
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN, UserRole.OFFICER, UserRole.AUDITOR)
  findAll(@Query() query: any) { return this.farmsService.findAll(query); }

  @Get(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN, UserRole.OFFICER, UserRole.AUDITOR)
  findOne(@Param('id') id: string) { return this.farmsService.findById(id); }

  @Patch(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN, UserRole.OFFICER)
  update(@Param('id') id: string, @Body() dto: UpdateFarmDto) { return this.farmsService.update(id, dto); }
}
