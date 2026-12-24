import { IsBoolean, IsOptional } from 'class-validator';

export class RefreshMentalModelDto {
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}
