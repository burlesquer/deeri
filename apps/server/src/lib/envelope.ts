import type { ApiResponse, ErrorCode } from '@deeri/shared';

export function ok<T>(data: T): ApiResponse<T> {
  return { success: true, data, error: null };
}

export function fail(code: ErrorCode, message: string): ApiResponse<never> {
  return { success: false, data: null, error: { code, message } };
}
