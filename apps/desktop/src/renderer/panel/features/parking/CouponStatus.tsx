import type { ParkingCouponDto, ParkingStatusDto } from '@deeri/shared';
import { useRef, useState } from 'react';
import { paginate } from '../../../shared/paginate';
import { Button } from '../../../shared/ui/Button';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { LoadGuard } from '../welfare/parts';
import { countText, fetchedLabel } from './parking-view';
import { useParkingLoad, type ParkingScope } from './useParking';

const FIRST_PAGE = 1;
/** 한 쪽에 놓는 카드 수(두 칸 × 두 줄). 할인권 종류가 많아도 화면이 길어지지 않는다. */
const COUPONS_PER_PAGE = 4;
const LIST_NAME = '할인권';
const EMPTY_TEXT = '아이파킹에 등록된 할인권이 없습니다.';

function CouponCard({ coupon }: { coupon: ParkingCouponDto }) {
  return (
    <li className="mp-hero">
      <p className="mp-small pk-coupon-name" title={coupon.name}>
        {coupon.name}
      </p>
      <p className="mp-hero-amount">
        {countText(coupon.remaining)}
        {coupon.remaining !== null && <span className="pk-unit">장 남음</span>}
      </p>
      <p className="mp-small">금일 사용 {countText(coupon.usedToday)}{coupon.usedToday !== null && '장'}</p>
    </li>
  );
}

/** 어느 매장 · 주차장의 현황인지: 빈 값은 건너뛴다. */
const placeLabel = (status: ParkingStatusDto): string => [status.store, status.parkingLot].filter((part) => part.trim()).join(' · ') || '-';

/**
 * 할인권 현황(모든 팀원): 주차 관리자의 PC가 아이파킹에서 읽어 서버에 올린 값.
 * 새로 고침을 누르면 주차 관리자는 아이파킹에서 새로 읽고, 팀원은 서버에 올라온 값을 다시 받는다.
 */
export function CouponStatus({ scope }: { scope: ParkingScope }) {
  const [page, setPage] = useState(FIRST_PAGE);
  // 새로 고침을 누른 다음 한 번만 강제로 받는다.
  const forceNext = useRef(false);
  const { data, loading, error, reload } = useParkingLoad(
    scope,
    () => {
      const force = forceNext.current;
      forceNext.current = false;
      return window.deeri.parking.status({ force });
    },
    'status',
  );
  const refresh = (): void => {
    forceNext.current = true;
    reload();
  };

  const paged = paginate(data?.coupons ?? [], page, COUPONS_PER_PAGE);

  return (
    <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
      {data && (
        <section className="stack stack-tight" aria-label="할인권 현황">
          <ListHead title={`${placeLabel(data)} · ${LIST_NAME} ${data.coupons.length}종`}>
            <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label={LIST_NAME} />
          </ListHead>
          {paged.items.length > 0 ? (
            <ul className="pk-coupons">
              {paged.items.map((coupon) => (
                <CouponCard key={coupon.key} coupon={coupon} />
              ))}
            </ul>
          ) : (
            <p className="pk-cars-empty">{EMPTY_TEXT}</p>
          )}
          <div className="row pk-status-foot">
            <p className="mp-small">
              기준 시각 {fetchedLabel(data.fetchedAt)} · 주차 관리자 {data.managerNickname || '-'}
            </p>
            <Button size="small" busy={loading} busyLabel="받는 중" onClick={refresh}>
              새로 고침
            </Button>
          </div>
        </section>
      )}
    </LoadGuard>
  );
}
