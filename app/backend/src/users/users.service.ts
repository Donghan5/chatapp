import { Injectable, InternalServerErrorException, NotFoundException, ConflictException, BadRequestException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository, Like } from "typeorm";
import { matchesNormalizedEmail, normalizeEmail } from "./email";
import { User } from "./entities/user.entity";
import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateProfileDto, UpdateSettingsDto } from "./dto/update-user.dto";

@Injectable()
export class UsersService {
	constructor(
		@InjectRepository(User)
		private readonly userRepository: Repository<User>,
	) { }

	async createUser(createUserDto: CreateUserDto): Promise<User> {
		try {
			const email = normalizeEmail(createUserDto.email);
			const exists = await this.userRepository.existsBy({ email: matchesNormalizedEmail(email) });
			if (exists) {
				throw new ConflictException('Email already exists');
			}

			const user = this.userRepository.create({ ...createUserDto, email });
			return await this.userRepository.save(user);
		} catch (error) {
			if (error instanceof ConflictException) {
				throw error;
			}
			if (error.code === '23505') {
				throw new ConflictException('Email already exists');
			}
			throw new InternalServerErrorException();
		}
	}

	async findByEmail(email: string): Promise<User | null> {
		const user = this.userRepository.findOneBy({
			email: email,
		})
		return user;
	}

	async getMyProfile(id: number): Promise<User> {
		const user = await this.userRepository.findOne({ where: { id } });
		if (!user) {
			throw new NotFoundException('User not found');
		}

		const { passwordHash, ...safeUser } = user;
		return safeUser as User;
	}

	async updateProfile(id: number, dto: UpdateProfileDto): Promise<void> {
		// Named explicitly so credentials and email can never be written through a profile update.
		const { username, statusMessage, avatarUrl } = dto;
		const changes = { username, statusMessage, avatarUrl };
		if (Object.values(changes).every((value) => value === undefined)) {
			throw new BadRequestException('No profile fields to update');
		}
		await this.userRepository.update(id, changes);
	}

	async updateSettings(id: number, dto: UpdateSettingsDto): Promise<User> {
		const user = await this.getMyProfile(id);

		// Merge settings
		user.settings = { ...user.settings, ...dto };

		return await this.userRepository.save(user);
	}

	async deleteMyProfile(id: number): Promise<void> {
		const result = await this.userRepository.delete(id);
		if (result.affected === 0) {
			throw new NotFoundException('User not found');
		}
	}

	async findUserById(id: number): Promise<User | null> {
		const user = await this.userRepository.findOne({ where: { id } });
		return user;
	}

	async searchUsers(query: string): Promise<User[]> {
		const users = await this.userRepository.find({
			where: [
				{ username: Like(`%${query}%`) },
				{ email: Like(`%${query}%`) },
			],
			select: ['id', 'username', 'email', 'avatarUrl', 'createdAt', 'updatedAt'],
		});
		return users;
	}
}