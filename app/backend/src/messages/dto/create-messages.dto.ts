import { IsInt, IsPositive, IsString, Matches } from "class-validator";

export class CreateMessageDto {
    @IsString()
    @Matches(/\S/, { message: 'content must not be blank' })
    content!: string;

    @IsInt()
    @IsPositive()
    roomId!: number;
}
