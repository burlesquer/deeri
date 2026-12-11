const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export interface DateRange {
  /** 조회 시작일, 화면 입력 형식(YYYY.MM.DD) */
  dateStart: string;
  /** 조회 종료일, 화면 입력 형식(YYYY.MM.DD) */
  dateEnd: string;
  /** 날짜 칸이 없을 때 누를 월 버튼의 글자(YYYY년MM월) */
  monthLabel: string;
  /** 승인일(APV_DY_8)이 이 달인지 볼 때 쓰는 앞 6자리(YYYYMM) */
  monthPrefix: string;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * month(YYYY-MM)의 조회 기간을 정한다. 연도와 월은 항상 한 쌍으로 받는다
 * (월만 받아 실행 시점의 연도를 붙이면 12/31 → 1/1에 엉뚱한 해를 조회한다).
 *
 * 끝 날짜는 month가 today의 달이면 today, 아니면 그 달의 마지막 날이다.
 */
export function resolveDateRange(month: string, today: string): DateRange {
  const monthMatch = MONTH_PATTERN.exec(month);
  if (!monthMatch) throw new Error('resolveDateRange: month must be YYYY-MM');
  const year = Number(monthMatch[1]);
  const monthNo = Number(monthMatch[2]);
  // 다음 달의 0일 = 이 달의 마지막 날(윤년 2월 포함)
  const lastDay = new Date(Date.UTC(year, monthNo, 0)).getUTCDate();

  const todayMatch = DATE_PATTERN.exec(today);
  const isCurrentMonth = todayMatch !== null && `${todayMatch[1]}-${todayMatch[2]}` === month;
  const endDay = isCurrentMonth ? Math.min(Math.max(Number(todayMatch[3]), 1), lastDay) : lastDay;

  const prefix = `${monthMatch[1]}.${monthMatch[2]}`;
  return {
    dateStart: `${prefix}.01`,
    dateEnd: `${prefix}.${pad2(endDay)}`,
    monthLabel: `${monthMatch[1]}년${monthMatch[2]}월`,
    monthPrefix: `${monthMatch[1]}${monthMatch[2]}`,
  };
}

/** 한국 시간 기준 오늘 날짜(YYYY-MM-DD) */
export function kstToday(now: Date): string {
  return new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}
