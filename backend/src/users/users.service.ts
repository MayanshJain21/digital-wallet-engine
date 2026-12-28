import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, QueryFailedError } from 'typeorm';
import type { UserProfile } from './dto/user-profile.dto';
import { Role, type RoleName } from './entities/role.entity';
import { UserRole } from './entities/user-role.entity';
import { User } from './entities/user.entity';

export interface NewUser {
  /** Must already be trimmed and in lower case. */
  email: string;
  fullName: string;
  passwordHash: string;
}

@Injectable()
export class UsersService {
  constructor(private readonly dataSource: DataSource) {}

  /** Runs inside the caller's transaction. The role is a separate argument, never user input. */
  async create(manager: EntityManager, input: NewUser, roleName: RoleName): Promise<UserProfile> {
    const role = await manager.findOneByOrFail(Role, { name: roleName });
    const user = await this.insert(manager, input);
    await manager.insert(UserRole, { userId: user.id, roleId: role.id });
    return toProfile(user, [roleName]);
  }

  async findCredentials(email: string): Promise<User | null> {
    return this.dataSource
      .getRepository(User)
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();
  }

  async findRoles(userId: string, manager = this.dataSource.manager): Promise<RoleName[]> {
    const grants = await manager.find(UserRole, { where: { userId }, relations: { role: true } });
    return grants.flatMap((grant) => (grant.role ? [grant.role.name] : [])).sort();
  }

  /** Relies on the unique constraint, because checking first would let two requests both pass. */
  private async insert(manager: EntityManager, input: NewUser): Promise<User> {
    try {
      return await manager.save(User, {
        email: input.email,
        fullName: input.fullName,
        passwordHash: input.passwordHash,
      });
    } catch (error) {
      if (violates(error, 'uq_users_email')) {
        throw new ConflictException({
          code: 'EMAIL_ALREADY_REGISTERED',
          message: 'An account with this email already exists',
        });
      }
      throw error;
    }
  }
}

export function toProfile(user: User, roles: RoleName[]): UserProfile {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    roles,
    createdAt: user.createdAt.toISOString(),
  };
}

function violates(error: unknown, constraint: string): boolean {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { constraint?: string }).constraint === constraint
  );
}
