import {
  IsEmail,
  IsString,
  IsStrongPassword,
  IsUUID,
  Length,
} from 'class-validator';

export class CreateDriverDto {
  @IsString()
  first_name: string;

  @IsString()
  last_name: string;

  @IsEmail()
  email: string;

  @IsUUID()
  company_id: string;

  @IsStrongPassword({
    minLength: 8,
    minLowercase: 1,
    minNumbers: 1,
    minSymbols: 1,
    minUppercase: 1,
  })
  @Length(8, 20)
  password: string;
}
