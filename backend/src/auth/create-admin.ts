import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { DataSource } from 'typeorm';
import { RoleName } from '../users/entities/role.entity';
import { UsersService } from '../users/users.service';
import { RegisterDto } from './dto/register.dto';
import { PasswordService } from './password.service';

/**
 * Creates an administrator under the same rules as registration. An existing account is never
 * promoted: anyone could have registered that address before the administrator did.
 */
export async function createAdmin(
  dataSource: DataSource,
  input: { email?: string; password?: string; fullName?: string },
): Promise<'created' | 'already-exists'> {
  const details = plainToInstance(RegisterDto, input);
  const problems = validateSync(details).flatMap((error) => Object.values(error.constraints ?? {}));
  if (problems.length > 0) throw new Error(`Invalid administrator details: ${problems.join('; ')}`);

  const users = new UsersService(dataSource);
  const existing = await users.findCredentials(details.email);
  if (existing) {
    if ((await users.findRoles(existing.id)).includes(RoleName.Admin)) return 'already-exists';
    throw new Error('This email belongs to a regular account, which will not be promoted');
  }

  const passwordHash = await new PasswordService().hash(details.password);
  await dataSource.transaction((manager) =>
    users.create(
      manager,
      { email: details.email, fullName: details.fullName, passwordHash },
      RoleName.Admin,
    ),
  );
  return 'created';
}
