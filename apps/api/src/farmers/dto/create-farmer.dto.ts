import { IsNotEmpty, IsString, IsOptional, IsInt, MaxLength, IsDateString, IsIn } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateFarmerDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(120) name: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(32) phone: string;
  @ApiProperty() @IsString() @IsNotEmpty() communityName: string;
  @ApiProperty() @IsString() @IsNotEmpty() lgaName: string;
  @ApiProperty() @IsString() @IsNotEmpty() stateName: string;
  @ApiPropertyOptional() @IsOptional() @IsString() communityId?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() dateOfBirth?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['Male', 'Female', 'Other']) gender?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() farmingExperience?: number;
}
