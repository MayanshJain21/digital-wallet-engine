import { Check, Column, CreateDateColumn, Entity, PrimaryColumn, Unique } from 'typeorm';

export enum RoleName {
  User = 'USER',
  Admin = 'ADMIN',
}

/** Reference data, created by the migration. */
@Entity('roles')
@Unique('uq_roles_name', ['name'])
@Check('chk_roles_name', `name IN ('USER', 'ADMIN')`)
export class Role {
  @PrimaryColumn({
    type: 'uuid',
    default: () => 'uuidv7()',
    primaryKeyConstraintName: 'pk_roles',
  })
  id: string;

  @Column({ type: 'varchar', length: 20 })
  name: RoleName;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
