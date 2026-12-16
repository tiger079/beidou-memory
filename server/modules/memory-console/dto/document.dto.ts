import type { CreateDocumentReq } from '@shared/api.interface';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CreateDocumentDto implements CreateDocumentReq {
  @IsString()
  @IsNotEmpty()
  bankId!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200000)
  content!: string;
}
