import { CloseButton } from './CloseButton';
import './ui.css';

export interface FormTitleProps {
  title: string;
  /** 폼이나 구역이 aria-labelledby로 가리킬 때 */
  id?: string;
  /** 화면 안의 폼은 h3, 화면 하나를 통째로 차지하면 h2 */
  level?: 2 | 3;
  /** 읽기만 하는 상세 화면을 닫는 ✕. 입력하는 폼은 주지 않고 아래의 FormActions(취소)로 그만둔다. */
  onClose?: () => void;
  /** 닫는 ✕의 이름. 기본은 "닫기" */
  closeLabel?: string;
  /** 요청이 진행 중이면 닫을 수 없다. */
  closeDisabled?: boolean;
}

/**
 * 화면 안에서 펼치는 폼과 상세 화면의 제목 줄.
 * 입력하는 폼은 제목만 두고 아래의 「취소 | 주 동작」으로 그만둔다. 읽기만 하는 상세 화면은 오른쪽 위에 닫는 ✕를 둔다.
 */
export function FormTitle({ title, id, level = 3, onClose, closeLabel, closeDisabled = false }: FormTitleProps) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <div className="form-title-row">
      <Heading className="form-title" id={id}>
        {title}
      </Heading>
      {onClose && <CloseButton onClick={onClose} label={closeLabel} disabled={closeDisabled} />}
    </div>
  );
}
