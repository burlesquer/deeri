import type { Character, UserDto } from '@deeri/shared';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import type { Presenter } from '../teams/presenter.js';

export interface MeService {
  describe(user: UserRecord): UserDto;
  updateCharacter(user: UserRecord, character: Character): UserDto;
  /** 닉네임과 이름(실명)을 함께 고친다. */
  updateProfile(user: UserRecord, profile: { nickname: string; name: string }): UserDto;
}

export function createMeService(deps: { users: UserRepository; presenter: Presenter }): MeService {
  const { users, presenter } = deps;
  return {
    describe: (user) => presenter.user(user),

    updateCharacter(user, character) {
      users.updateCharacter(user.id, character);
      return presenter.user({ ...user, character });
    },

    updateProfile(user, profile) {
      users.updateProfile(user.id, profile);
      return presenter.user({ ...user, ...profile });
    },
  };
}
