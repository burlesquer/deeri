import type { ReactNode } from 'react';
import { BackButton } from './BackButton';
import './ui.css';

export interface FormTitleProps {
  title: string;
  /** 폼이나 구역이 aria-labelledby로 가리킬 때 */
  id?: string;
  /** 화면 안의 폼은 h3, 화면 하나를 통째로 차지하면 h2 */
  level?: 2 | 3;
  /** 읽기만 하는 상세 화면에서 목록으로 돌아간다(제목 왼쪽의 「◀ 목록」). 입력하는 폼은 주지 않고 아래의 FormActions(취소)로 그만둔다. */
  onBack?: () => void;
  /** 돌아갈 곳의 이름. 기본은 "목록" */
  backLabel?: string;
  /** 요청이 진행 중이면 떠날 수 없다. */
  backDisabled?: boolean;
  /** 제목 줄 오른쪽 끝에 두는 작은 버튼. 화면 전체에 걸리는 동작에만 쓴다(예: 의견 삭제). */
  actions?: ReactNode;
}

/**
 * 화면 안에서 펼치는 폼과 상세 화면의 제목 줄.
 * 입력하는 폼은 제목만 두고 아래의 「취소 | 주 동작」으로 그만둔다. 읽기만 하는 상세 화면은 제목 왼쪽에 「◀ 목록」을 둔다(✕는 창과 덮개를 닫는 데에만 쓴다).
 */
export function FormTitle({ title, id, level = 3, onBack, backLabel, backDisabled = false, actions }: FormTitleProps) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <div className="form-title-row">
      {onBack && <BackButton onClick={onBack} label={backLabel} disabled={backDisabled} />}
      <Heading className="form-title" id={id}>
        {title}
      </Heading>
      {actions}
    </div>
  );
}
