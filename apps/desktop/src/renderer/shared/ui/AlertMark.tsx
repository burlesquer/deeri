import './controls.css';

export interface AlertMarkProps {
  /** 화면 낭독기에 읽어 줄 뜻 (예: 확인할 내역이 있습니다) */
  label: string;
}

/** 확인하거나 처리할 것이 있다는 노란 느낌표. 색만으로 알리지 않도록 항상 ! 글자와 읽을 말을 함께 둔다. */
export function AlertMark({ label }: AlertMarkProps) {
  return (
    <span className="alert-mark" role="img" aria-label={label}>
      !
    </span>
  );
}
