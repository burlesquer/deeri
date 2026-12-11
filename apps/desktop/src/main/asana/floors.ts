import { ASANA_FLOORS, ATTENDEES_FIELD_NAME, type AsanaFloorId } from '../../common/asana';
import { ok, type Result } from '../../common/result';
import type { AsanaClient } from './client';
import { fieldSettingSchema, parseEach, sectionSchema, toRooms, type FloorContext } from './mapping';

/** 룸을 적는 선택형 필드의 이름. 선택지는 '[16층] NAVY ROOM'처럼 룸 이름으로 끝난다. */
const ROOM_FIELD_NAME = '회의실';

/** 한 층의 프로젝트에서 알아 둔 것: 룸(섹션)과 사용자 지정 필드의 gid */
export interface FloorInfo extends FloorContext {
  /** 참석자(사람) 필드. 프로젝트에 없으면 null */
  attendeesFieldGid: string | null;
  /** 회의실(선택) 필드. 프로젝트에 없으면 null */
  roomField: { gid: string; options: readonly { gid: string; name: string }[] } | null;
}

export const projectGidOf = (floor: AsanaFloorId): string =>
  ASANA_FLOORS.find((entry) => entry.id === floor)?.projectGid ?? '';

/** 룸 이름에 맞는 회의실 선택지. 없으면 null (그 필드는 비워 둔다) */
export function roomOptionGid(info: FloorInfo, roomName: string): string | null {
  const wanted = roomName.trim().toUpperCase();
  return info.roomField?.options.find((option) => option.name.trim().toUpperCase().endsWith(wanted))?.gid ?? null;
}

export async function loadFloor(client: AsanaClient, token: string, floor: AsanaFloorId): Promise<Result<FloorInfo>> {
  const projectGid = projectGidOf(floor);
  const [sections, settings] = await Promise.all([
    client.list({ token, path: `/projects/${projectGid}/sections`, query: { opt_fields: 'name' } }),
    client.list({
      token,
      path: `/projects/${projectGid}/custom_field_settings`,
      query: {
        opt_fields:
          'custom_field.name,custom_field.resource_subtype,custom_field.enum_options.name,custom_field.enum_options.enabled',
      },
    }),
  ]);
  if (!sections.ok) return sections;
  if (!settings.ok) return settings;
  const fields = parseEach(fieldSettingSchema, settings.data).map((setting) => setting.custom_field);
  const attendees = fields.find((field) => field.resource_subtype === 'people' && field.name === ATTENDEES_FIELD_NAME);
  const room = fields.find((field) => field.resource_subtype === 'enum' && field.name === ROOM_FIELD_NAME);
  return ok({
    floor,
    projectGid,
    rooms: toRooms(parseEach(sectionSchema, sections.data)),
    attendeesFieldGid: attendees?.gid ?? null,
    roomField: room
      ? {
          gid: room.gid,
          options: (room.enum_options ?? [])
            .filter((option) => option.enabled !== false)
            .map(({ gid, name }) => ({ gid, name })),
        }
      : null,
  });
}
