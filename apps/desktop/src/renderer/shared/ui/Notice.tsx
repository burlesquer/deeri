import type { ReactNode } from 'react';
import './ui.css';

export interface NoticeProps {
  /** error는 반전(검정 바탕), dev는 "개발 모드" 표시가 붙은 점선 상자 */
  tone?: 'info' | 'error' | 'dev';
  children: ReactNode;
}

const TAGS: Readonly<Record<NonNullable<NoticeProps['tone']>, string | null>> = {
  info: null,
  error: '오류',
  dev: '개발 모드',
};

/** 폼 위아래에 보여 주는 한 줄 안내. 오류는 즉시 읽히도록 alert로 알린다. */
export function Notice({ tone = 'info', children }: NoticeProps) {
  const tag = TAGS[tone];
  return (
    <p className={`notice notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {tag && <span className="notice-tag">{tag}</span>}
      <span>{children}</span>
    </p>
  );
}
