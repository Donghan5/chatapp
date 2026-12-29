import { IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';

// Deliberately not derived from CreateChatRoomDto: the room type and its participants
// must not be changed through a room update.
export class UpdateChatRoomDto {
  @IsString()
  @Matches(/\S/, { message: 'name must not be blank' })
  @MaxLength(255)
  // Not IsOptional: that also lets null through, and the column is NOT NULL.
  @ValidateIf((_, value) => value !== undefined)
  name?: string;

  @IsString()
  @MaxLength(255)
  @IsOptional()
  description?: string;
}
