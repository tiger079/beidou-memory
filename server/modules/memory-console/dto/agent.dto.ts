import {
  AGENT_CHANNELS,
  type CreateAgentReq,
  type UpdateAgentReq,
} from '@shared/api.interface';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class CreateAgentDto implements CreateAgentReq {
  @IsString()
  @IsNotEmpty()
  agentName!: string;

  @IsString()
  @IsIn(['partner', 'native', 'assistant', 'other'])
  agentType!: 'partner' | 'native' | 'assistant' | 'other';

  @IsString()
  @IsIn(AGENT_CHANNELS)
  channel!: 'A' | 'B' | 'C' | 'D';

  @IsOptional()
  @IsString()
  background?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  skepticism?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  literalism?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  empathy?: number;
}

export class UpdateAgentDto implements UpdateAgentReq {
  @IsOptional()
  @IsString()
  @IsIn(AGENT_CHANNELS)
  channel?: 'A' | 'B' | 'C' | 'D';

  @IsOptional()
  @IsString()
  @IsIn(['pending', 'active', 'disabled'])
  status?: 'pending' | 'active' | 'disabled';

  @IsOptional()
  @IsString()
  apiKeyRef?: string;
}
