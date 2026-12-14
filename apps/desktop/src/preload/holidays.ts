import type { HolidaysApi } from '../common/holidays-api';
import { IPC } from '../common/ipc';
import type { AssetsBridge } from './assets';

/** `window.deeri.holidays`. 정해진 채널만 부른다. */
export function createHolidaysApi({ invoke, subscribe }: Omit<AssetsBridge, 'send'>): HolidaysApi {
  return {
    year: (input) => invoke(IPC.holidaysYear, input),
    onChanged: (listener) => subscribe<number>(IPC.holidaysChanged, (year) => listener(year)),
  };
}
