import { IsInt, IsPositive } from 'class-validator';

export class InviteUserDto {
    @IsInt()
    @IsPositive()
    targetUserId: number;
}
