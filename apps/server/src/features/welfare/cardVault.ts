import type { WelfareAccountRecord } from './accountRepository.js';
import type { SecretBox } from './secretBox.js';

/**
 * 카드번호 전체를 암호화해 두고 꺼낸다. 암호문은 그 사용자 아이디에 묶여 다른 사람의 행으로 옮겨 붙일 수 없다.
 * 꺼낸 번호는 장부(엑셀)와 가린 표시에만 쓴다. 로그나 오류 문구에 넣지 않는다.
 */
export interface CardVault {
  seal(userId: string, cardNumber: string): string;
  /** 전체 번호를 모르거나(예전 계정) 읽을 수 없으면(키가 바뀜) null */
  open(account: Pick<WelfareAccountRecord, 'userId' | 'cardNumberEnc'>): string | null;
}

export function createCardVault(secrets: SecretBox): CardVault {
  return {
    seal: (userId, cardNumber) => secrets.encrypt(cardNumber, userId),

    open: ({ userId, cardNumberEnc }) => {
      if (cardNumberEnc === null) return null;
      try {
        return secrets.decrypt(cardNumberEnc, userId);
      } catch {
        // 읽을 수 없는 번호는 "모르는 번호"와 같다. 끝 4자리로 계속 쓸 수 있고, 재인증하면 다시 채워진다.
        return null;
      }
    },
  };
}
