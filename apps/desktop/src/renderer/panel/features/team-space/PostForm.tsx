import { TEAM_SPACE_LIMITS, type BoardPostDto } from '@deeri/shared';
import { useState, type FormEvent } from 'react';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { isDirty } from '../../../shared/ui/discard-guard';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import { FormActions } from '../../../shared/ui/FormActions';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { Switch } from '../../../shared/ui/Switch';
import { TextField } from '../../../shared/ui/TextField';
import { useTeamSpaceRequest } from './team-space-context';
import { postTextareaRows, POST_BODY_TEXT_WIDTH } from './team-space-layout';
import { TextArea } from './TextArea';
import {
  cleanLineInput,
  counterText,
  postFormErrors,
  postFormRequest,
  type PostFormErrors,
  type PostFormValues,
} from './text-limits';
import { countVisibleLines, fitInput } from './visible-lines';

const L = TEAM_SPACE_LIMITS;
const TITLE_ID = 'space-post-form-title';
/** 입력칸에 보이는 줄 수. 글 보기는 이보다 넓어서 줄이 더 늘지 않는다. */
/** 글 보기에서 차지하는 줄 수: 입력칸은 더 좁아 접히는 자리가 다르므로, 읽는 화면의 폭으로 센다. */
const bodyLines = (body: string): number => countVisibleLines(body, POST_BODY_TEXT_WIDTH);
const BODY_LIMITS = { chars: L.postBodyMax, lines: L.postBodyLinesMax, countLines: bodyLines };
const EMPTY: PostFormValues = { title: '', body: '', notice: false };

export interface PostFormProps {
  /** 고칠 글. 없으면 새 글 */
  current?: BoardPostDto;
  onClose: () => void;
  /** 올리거나 고친 글 */
  onSaved: (post: BoardPostDto) => void;
}

/** 글쓰기·글 수정. 제목과 내용의 제한(글자 수, 보이는 줄 수)을 입력하는 동안에도 지킨다. */
export function PostForm({ current, onClose, onSaved }: PostFormProps) {
  const [initial] = useState<PostFormValues>(() =>
    current ? { title: current.title, body: current.body, notice: current.notice } : EMPTY,
  );
  const [values, setValues] = useState<PostFormValues>(initial);
  const [errors, setErrors] = useState<PostFormErrors>({});
  const { run, busy, error, clearError } = useTeamSpaceRequest();

  const change = (patch: Partial<PostFormValues>): void => {
    setValues((value) => ({ ...value, ...patch }));
    setErrors({});
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const request = postFormRequest(values);
    setErrors(postFormErrors(values));
    if (!request) return;
    const saved = await run(() =>
      current
        ? window.deeri.teamSpace.updatePost({ id: current.id, post: request })
        : window.deeri.teamSpace.createPost(request),
    );
    if (saved) onSaved(saved);
  };

  const close = (): void => {
    clearError();
    onClose();
  };
  const guard = useDiscardGuard({ dirty: isDirty(initial, values), busy, onClose: close });

  return (
    <div className="team-screen">
      <section className="team-head" aria-labelledby={TITLE_ID}>
        <FormTitle title={current ? '글 수정' : '글쓰기'} id={TITLE_ID} level={2} />
        <form className="stack stack-tight space-scroll-area" onSubmit={(event) => void submit(event)} noValidate>
          <TextField
            label="제목"
            value={values.title}
            onChange={(text) => change({ title: cleanLineInput(text, L.postTitleMax) })}
            error={errors.title}
            hint={counterText(values.title, L.postTitleMax)}
            maxLength={L.postTitleMax}
            disabled={busy}
            autoFocus
          />
          <TextArea
            label={`내용 (${L.postBodyLinesMax}줄까지)`}
            value={values.body}
            onChange={(text) => change({ body: fitInput(values.body, text, BODY_LIMITS) })}
            rows={postTextareaRows()}
            maxLength={L.postBodyMax}
            hint={`${counterText(values.body, L.postBodyMax)}자 · 읽는 화면에서 ${bodyLines(values.body)} / ${L.postBodyLinesMax}줄`}
            error={errors.body}
            disabled={busy}
          />
          <Switch
            label="공지로 올리기"
            description="목록 맨 위에 올라갑니다."
            checked={values.notice}
            onChange={(notice) => change({ notice })}
            disabled={busy}
          />
          <ErrorNotice error={error} />
          <FormActions onCancel={guard.requestClose} cancelDisabled={busy}>
            <Button type="submit" size="small" variant="primary" busy={busy} busyLabel={current ? '저장 중' : '올리는 중'}>
              {current ? '저장' : '올리기'}
            </Button>
          </FormActions>
        </form>
        {guard.dialog}
      </section>
    </div>
  );
}
