import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { FarmersService } from './farmers.service';
import { CreateFarmerDto } from './dto/create-farmer.dto';
import { UpdateFarmerDto } from './dto/update-farmer.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('farmers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('farmers')
export class FarmersController {
  constructor(private farmersService: FarmersService) {}

  @Post()
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN, UserRole.OFFICER)
  create(@Body() dto: CreateFarmerDto, @CurrentUser() user: any) {
    return this.farmersService.create(dto, user.id);
  }

  @Get()
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN, UserRole.OFFICER, UserRole.AUDITOR)
  findAll(@Query() query: any) { return this.farmersService.findAll(query); }

  @Get('me')
  @Roles(UserRole.FARMER)
  me(@CurrentUser() user: any) { return this.farmersService.findByUserId(user.id); }

  @Get(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN, UserRole.OFFICER, UserRole.AUDITOR)
  findOne(@Param('id') id: string) { return this.farmersService.findById(id); }

  @Patch(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN, UserRole.OFFICER)
  update(@Param('id') id: string, @Body() dto: UpdateFarmerDto) { return this.farmersService.update(id, dto); }
}
