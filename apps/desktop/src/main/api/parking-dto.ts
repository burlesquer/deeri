import type {
  ParkingOverviewDto,
  ParkingPersonDto,
  ParkingRequestDto,
  ParkingRequestPage,
  ParkingStatusDto,
} from '@deeri/shared';
import { z } from 'zod';

/** 주차 응답 검증용 스키마. 모양은 @deeri/shared parking.ts의 DTO 인터페이스와 같아야 한다. */
const accountStateSchema = z.enum(['none', 'verified', 'expired']);
const count = z.number().int().nonnegative();

export const parkingOverviewDtoSchema: z.ZodType<ParkingOverviewDto> = z.object({
  isManager: z.boolean(),
  managerNickname: z.string(),
  account: accountStateSchema,
  pendingCount: count,
  unseenCount: count,
});

export const parkingStatusDtoSchema: z.ZodType<ParkingStatusDto> = z.object({
  account: accountStateSchema,
  managerNickname: z.string(),
  store: z.string(),
  parkingLot: z.string(),
  coupons: z.array(
    z.object({ key: z.string(), name: z.string(), remaining: count.nullable(), usedToday: count.nullable() }),
  ),
  fetchedAt: z.string().nullable(),
});

const personSchema: z.ZodType<ParkingPersonDto> = z.object({
  id: z.string(),
  nickname: z.string(),
  name: z.string().nullable(),
});

export const parkingRequestDtoSchema: z.ZodType<ParkingRequestDto> = z.object({
  id: z.string(),
  requester: personSchema,
  carNumber: z.string(),
  couponKey: z.string(),
  couponName: z.string(),
  count: z.number().int().positive(),
  department: z.string(),
  userName: z.string(),
  company: z.string(),
  reason: z.string(),
  memo: z.string(),
  state: z.enum(['pending', 'approved', 'rejected', 'revoked']),
  applying: z.boolean(),
  revoking: z.boolean(),
  revokedAt: z.string().nullable(),
  revokedBy: personSchema.nullable(),
  rejectReason: z.string().nullable(),
  appliedCarNumber: z.string().nullable(),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
  decidedBy: personSchema.nullable(),
  seen: z.boolean(),
});

export const parkingRequestPageSchema: z.ZodType<ParkingRequestPage> = z.object({
  items: z.array(parkingRequestDtoSchema),
  total: count,
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  pageCount: count,
});
