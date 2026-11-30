import { IsEmail, IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

export class RegisterDto {
  @IsString()
  @Matches(/\S/u)
  @MaxLength(100)
  username!: string;

  @IsEmail()
  @MaxLength(100)
  email!: string;

  @IsString()
  @IsNotEmpty()
  password!: string;
}
