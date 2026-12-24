import { IsNotEmpty, IsString } from 'class-validator';

export class CreateMentalModelDto {
  @IsString()
  @IsNotEmpty()
  bankId!: string;

  @IsString()
  @IsNotEmpty()
  question!: string;
}
