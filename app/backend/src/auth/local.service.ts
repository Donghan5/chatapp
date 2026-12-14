import { Injectable, UnauthorizedException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { User } from "../users/entities/user.entity";
import { matchesNormalizedEmail } from "../users/email";
import { compare } from "bcrypt";

@Injectable()
export class LocalService {
	constructor(
		@InjectRepository(User) private usersRepository: Repository<User>,
	) { }

	async validateUser(email: string, pass: string): Promise<User> {
		const select = ['id', 'email', 'passwordHash', 'username', 'provider'] as const;
		const exactMatch = await this.usersRepository.findOne({
			where: { email },
			select: [...select],
		});

		// Prefer the original address when legacy accounts differ only by case.
		const matches = exactMatch ? [exactMatch] : await this.usersRepository.find({
			where: { email: matchesNormalizedEmail(email) },
			select: [...select],
			take: 2,
		});
		const [user] = matches;

		if (matches.length === 1 && user.provider === 'local' && user.passwordHash && await compare(pass, user.passwordHash)) {
			const { passwordHash, ...result } = user;
			return result as User;
		}

		throw new UnauthorizedException('Invalid email or password');
	}
}