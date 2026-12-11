import './placeholder.css';

export interface PlaceholderScreenProps {
  title: string;
  /** 이 자리에 무엇이 들어올지 한 줄 설명 */
  description: string;
}

/** 아직 만들지 않은 업무 기능의 자리 표시 화면 */
export function PlaceholderScreen({ title, description }: PlaceholderScreenProps) {
  return (
    <section className="placeholder" aria-labelledby="placeholder-title">
      <h2 className="placeholder-title" id="placeholder-title">
        {title}
      </h2>
      <p className="placeholder-status">준비 중입니다</p>
      <p className="placeholder-description">{description}</p>
    </section>
  );
}
