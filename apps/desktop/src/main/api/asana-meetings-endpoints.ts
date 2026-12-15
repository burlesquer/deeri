import { asanaMeetingNewsDtoSchema } from '@deeri/shared';
import type { ApiClient } from './client';
import { doneSchema } from './dto';

/** 아사나 회의의 "봤다" 기록 엔드포인트. @deeri/shared asana-meetings.ts 맨 위의 문서 주석을 따른다. */
export function createAsanaMeetingEndpoints(client: ApiClient) {
  return {
    asanaMeetingsSync: (gids: readonly string[]) =>
      client.request({ method: 'POST', path: '/asana/meetings/sync', body: { gids }, schema: asanaMeetingNewsDtoSchema, auth: true }),
    asanaMeetingSeen: (gid: string) =>
      client.request({ method: 'POST', path: '/asana/meetings/seen', body: { gid }, schema: doneSchema, auth: true }),
  };
}
