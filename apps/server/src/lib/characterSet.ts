import { CHARACTER_SET, CHARACTER_SET_HEADER, characterForSet, characterSchema, parseCharacterSet } from '@deeri/shared';
import type { FastifyInstance } from 'fastify';

const CHARACTER_KEY = 'character';

/** 응답 안의 캐릭터를 모두 그 판이 읽을 수 있는 것으로 바꾼 새 값을 돌려준다. 받은 값은 건드리지 않는다. */
export function lowerCharacters(value: unknown, set: number): unknown {
  if (Array.isArray(value)) return value.map((entry) => lowerCharacters(entry, set));
  // 날짜 같은 다른 객체는 그대로 둔다: 풀어 쓰면 값이 달라진다.
  if (value === null || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => {
      const character = key === CHARACTER_KEY ? characterSchema.safeParse(entry) : null;
      return [key, character?.success ? characterForSet(character.data, set) : lowerCharacters(entry, set)];
    }),
  );
}

/**
 * 옛 앱이 새 캐릭터 때문에 화면을 잃지 않게 한다.
 * 옛 앱은 자기가 아는 번호까지만 받아들여서, 팀원 하나가 새 부품을 쓰면 그 팀원이 든 응답(팀원 목록, 게시판, 일정 등)을 통째로 읽지 못한다.
 * 그래서 X-Deeri-Character-Set이 지금 판보다 낮은(또는 없는) 요청에는 모르는 부품을 0번으로 내려서 답한다. 저장된 값은 그대로다.
 * 모든 라우트에 걸리도록 라우트보다 먼저 등록한다.
 */
export function registerCharacterSetHook(app: FastifyInstance): void {
  app.addHook('preSerialization', async (request, _reply, payload) => {
    const set = parseCharacterSet(request.headers[CHARACTER_SET_HEADER]);
    return set >= CHARACTER_SET ? payload : lowerCharacters(payload, set);
  });
}
