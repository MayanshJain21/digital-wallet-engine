import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'auth:is-public';

/** Opts a route out of authentication. Every route without it requires an access token. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
