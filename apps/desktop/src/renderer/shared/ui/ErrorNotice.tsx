import { errorLines, type ClientError } from '../../../common/result';
import { Notice } from './Notice';

/** 요청 실패 안내. 개발 실행에서 서버에 닿지 못한 경우에는 원인을 짐작할 수 있는 둘째 줄이 붙는다. */
export function ErrorNotice({ error }: { error: ClientError | null }) {
  if (!error) return null;
  const [message, ...details] = errorLines(error, window.deeri.app.isDev);
  return (
    <Notice tone="error">
      {message}
      {details.map((detail) => (
        <span key={detail} className="notice-detail">
          {detail}
        </span>
      ))}
    </Notice>
  );
}
