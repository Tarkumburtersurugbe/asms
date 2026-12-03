import { Controller, Get, Post, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { LocationsService } from './locations.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('locations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('locations')
export class LocationsController {
  constructor(private locationsService: LocationsService) {}

  @Get('states')
  getStates() { return this.locationsService.findAllStates(); }

  @Get('lgas')
  getLgas(@Query('stateId') stateId: string) { return this.locationsService.findLgasByState(stateId); }

  @Get('communities')
  getCommunities(@Query('lgaId') lgaId: string) { return this.locationsService.findCommunitiesByLga(lgaId); }

  @Post('states')
  @UseGuards(RolesGuard)
  @Roles(UserRole.SUPER_ADMIN)
  createState(@Body() body: { name: string; code: string }) {
    return this.locationsService.createState(body.name, body.code);
  }

  @Post('lgas')
  @UseGuards(RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN)
  createLga(@Body() body: { stateId: string; name: string; code: string }) {
    return this.locationsService.createLga(body.stateId, body.name, body.code);
  }

  @Post('communities')
  @UseGuards(RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN)
  createCommunity(@Body() body: { lgaId: string; name: string }) {
    return this.locationsService.createCommunity(body.lgaId, body.name);
  }
}
