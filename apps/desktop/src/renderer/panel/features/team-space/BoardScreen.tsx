import type { BoardPostDto } from '@deeri/shared';
import { useCallback, useState } from 'react';
import { BoardList } from './BoardList';
import { PostForm } from './PostForm';
import { PostView } from './PostView';

/** 게시판 화면 안의 자리: 목록, 글 보기, 글쓰기·고치기 */
type BoardView =
  | { kind: 'list' }
  | { kind: 'post'; id: string }
  | { kind: 'write' }
  | { kind: 'edit'; post: BoardPostDto };

const LIST: BoardView = { kind: 'list' };
const FIRST_PAGE = 1;

/** 팀 게시판. 목록으로 돌아올 때마다 그 쪽을 새로 받아 읽음 표시와 댓글 수가 맞춰진다. */
export function BoardScreen() {
  const [view, setView] = useState<BoardView>(LIST);
  const [page, setPage] = useState(FIRST_PAGE);
  const onPage = useCallback((next: number) => setPage(next), []);

  switch (view.kind) {
    case 'post':
      return (
        <PostView
          id={view.id}
          onClose={() => setView(LIST)}
          onEdit={(post) => setView({ kind: 'edit', post })}
          onRemoved={() => setView(LIST)}
        />
      );
    case 'write':
      return (
        <PostForm
          onClose={() => setView(LIST)}
          onSaved={() => {
            // 새 글은 목록 맨 위(공지는 공지 자리)에 올라오므로 첫 쪽 목록으로 돌아가 등록을 확인시킨다.
            setPage(FIRST_PAGE);
            setView(LIST);
          }}
        />
      );
    case 'edit':
      return (
        <PostForm
          current={view.post}
          onClose={() => setView({ kind: 'post', id: view.post.id })}
          onSaved={(post) => setView({ kind: 'post', id: post.id })}
        />
      );
    default:
      return (
        <BoardList
          page={page}
          onPage={onPage}
          onOpen={(id) => setView({ kind: 'post', id })}
          onWrite={() => setView({ kind: 'write' })}
        />
      );
  }
}
