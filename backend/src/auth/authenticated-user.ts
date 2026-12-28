import type { UserProfile } from '../users/dto/user-profile.dto';

/** Attached to the request after the access token and its session have been verified. */
export interface AuthenticatedUser {
  profile: UserProfile;
  sessionId: string;
}
