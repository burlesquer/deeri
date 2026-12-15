import { feedbackBodySchema, OPERATOR_LIMITS } from '@deeri/shared';
import { useState, type FormEvent } from 'react';
import { firstError } from '../../../../common/validation';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { FormActions } from '../../../shared/ui/FormActions';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import { TextArea } from '../team-space/TextArea';
import { cleanFeedbackText, counterText } from './support-format';

const L = OPERATOR_LIMITS;
const TITLE_ID = 'feedback-form-title';
/**
 * 입력칸의 줄 수(작은 글꼴 18px 줄). 글 폭(본문 406 - 테두리 6 - 여백 16)에 500자를 줄바꿈 없이 쓰면 16줄이라 대부분의 글은 그대로 보인다.
 * 줄바꿈을 많이 넣은 긴 글(feedbackBodyLinesMax줄까지)을 다 담을 만큼 키우지는 않는다: 그런 글은 입력칸 안에서 넘겨 본다(support.css).
 */
const ROWS = 19;

export interface FeedbackFormProps {
  onClose: () => void;
  /** 보냈다: 목록으로 돌아간다 */
  onSent: () => void;
}

/** 의견 보내기. 화면은 내용만 보낸다(운영체제는 메인 프로세스가 붙인다). */
export function FeedbackForm({ onClose, onSent }: FeedbackFormProps) {
  const [body, setBody] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const { run, busy, error, clearError } = useRequest();

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const invalid = firstError(feedbackBodySchema, body);
    setFieldError(invalid);
    if (invalid) return;
    if (await run(() => window.deeri.support.sendFeedback({ body }))) onSent();
  };

  const close = (): void => {
    clearError();
    onClose();
  };
  const guard = useDiscardGuard({ dirty: body.trim() !== '', busy, onClose: close });

  return (
    <section className="stack stack-tight" aria-labelledby={TITLE_ID}>
      <FormTitle title="의견 보내기" id={TITLE_ID} level={2} />
      <p className="support-hint">불편한 점, 고쳤으면 하는 것, 있었으면 하는 기능을 적어 주세요. Deeri 운영자에게 전달됩니다.</p>
      <form className="stack stack-tight support-small-area support-scroll-area" onSubmit={(event) => void submit(event)} noValidate>
        <TextArea
          label={`내용 (${L.feedbackBodyLinesMax}줄까지)`}
          value={body}
          onChange={(text) => {
            setBody(cleanFeedbackText(text));
            setFieldError(null);
          }}
          rows={ROWS}
          maxLength={L.feedbackBodyMax}
          hint={counterText(body, L.feedbackBodyMax)}
          error={fieldError}
          disabled={busy}
        />
        <ErrorNotice error={error} />
        <FormActions onCancel={guard.requestClose} cancelDisabled={busy}>
          <Button type="submit" size="small" variant="primary" busy={busy} busyLabel="보내는 중">
            보내기
          </Button>
        </FormActions>
      </form>
      {guard.dialog}
    </section>
  );
}
