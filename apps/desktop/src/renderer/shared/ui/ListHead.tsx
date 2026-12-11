import type { ReactNode } from 'react';
import './ui.css';

export interface ListHeadProps {
  /** 목록 이름과 개수 (예: 팀원 20명) */
  title: string;
  /** 제목을 상태 줄로 읽어 줄지 (검색 결과 개수처럼 바뀌는 값) */
  live?: boolean;
  /** 오른쪽에 놓는 쪽 이동 */
  children?: ReactNode;
}

/** 목록 위의 한 줄: 왼쪽에 제목, 오른쪽에 쪽 이동. 쪽 이동이 없어도 높이는 같다. */
export function ListHead({ title, live = false, children }: ListHeadProps) {
  return (
    <div className="list-head">
      <h3 className="list-head-title" role={live ? 'status' : undefined}>
        {title}
      </h3>
      {children}
    </div>
  );
}
