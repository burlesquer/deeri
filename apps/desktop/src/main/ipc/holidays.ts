import { holidayYearInputSchema } from '../../common/holidays-api';
import { IPC } from '../../common/ipc';
import type { IpcContext } from './context';
import type { IpcRouter } from './router';

/** 쉬는 날(공휴일). 받아 둔 목록을 바로 돌려준다(main/holidays/service.ts). */
export function registerHolidaysIpc(router: IpcRouter, ctx: Pick<IpcContext, 'holidays'>): void {
  router.handle(IPC.holidaysYear, holidayYearInputSchema, ({ year }) => ctx.holidays.year(year));
}
