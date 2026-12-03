import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ProgrammesService } from './programmes.service';
import { CreateProgrammeDto } from './dto/create-programme.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('programmes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('programmes')
export class ProgrammesController {
  constructor(private programmesService: ProgrammesService) {}

  @Post()
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN)
  create(@Body() dto: CreateProgrammeDto, @CurrentUser() user: any) {
    return this.programmesService.create(dto, user.id);
  }

  @Get()
  findAll(@Query() query: any) { return this.programmesService.findAll(query); }

  @Get(':id')
  findOne(@Param('id') id: string) { return this.programmesService.findById(id); }

  @Patch(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN)
  update(@Param('id') id: string, @Body() body: Partial<CreateProgrammeDto>) {
    return this.programmesService.update(id, body);
  }

  @Post(':id/approve')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN)
  approve(@Param('id') id: string) { return this.programmesService.approve(id); }

  @Post(':id/publish')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN)
  publish(@Param('id') id: string) { return this.programmesService.publish(id); }
}
