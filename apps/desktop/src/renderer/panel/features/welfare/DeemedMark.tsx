import { DEEMED_MARK_TEXT } from './sign-deadline';
import './welfare.css';

/** 자동 서명된 캡처·확인서·보고서 위의 검은 띠. 부모(.viewer-sheet)의 가운데에 놓이고, 긴 종이에서는 열자마자 보이는 자리에 놓인다. */
export function DeemedMark() {
  return <p className="deemed-mark">{DEEMED_MARK_TEXT}</p>;
}
