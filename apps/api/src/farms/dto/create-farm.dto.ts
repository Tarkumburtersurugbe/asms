import { IsString, IsNotEmpty, IsOptional, IsNumber, IsArray, ArrayMinSize } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateFarmDto {
  @ApiProperty() @IsString() @IsNotEmpty() farmerId: string;
  @ApiPropertyOptional() @IsOptional() @IsString() name?: string;
  @ApiProperty() @IsString() @IsNotEmpty() communityName: string;
  @ApiProperty() @IsString() @IsNotEmpty() lgaName: string;
  @ApiProperty() @IsString() @IsNotEmpty() stateName: string;
  @ApiProperty() @IsNumber() sizeHectares: number;
  @ApiPropertyOptional() @IsOptional() @IsString() landOwnership?: string;
  @ApiProperty() @IsString() @IsNotEmpty() farmingType: string;
  @ApiProperty() @IsArray() @ArrayMinSize(1) crops: string[];
  @ApiPropertyOptional() @IsOptional() @IsNumber() latitude?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() longitude?: number;
}
