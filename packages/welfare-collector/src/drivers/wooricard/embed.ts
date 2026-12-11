export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

/** JSON 문자열 안에서는 안전하지만 스크립트 문맥에서는 줄이나 태그를 끊을 수 있는 문자들 */
const UNSAFE_IN_SCRIPT = /[<>\u2028\u2029]/g;

/**
 * 값을 페이지에서 실행할 자바스크립트 소스에 "데이터"로 넣을 수 있는 리터럴로 바꾼다.
 *
 * 아이디·비밀번호·카드 끝자리처럼 밖에서 받은 값은 절대 소스 문자열에 그대로 이어 붙이지 않고
 * 반드시 이 함수를 거친다. 따옴표·역슬래시·줄바꿈은 JSON 직렬화가 이스케이프하고,
 * `</script>`나 U+2028/2029처럼 JSON은 통과시키는 문자도 \uXXXX로 바꾼다.
 */
export function embedValue(value: JsonValue): string {
  const json = JSON.stringify(value);
  if (json === undefined) throw new Error('embedValue: value is not serializable');
  return json.replace(
    UNSAFE_IN_SCRIPT,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

/**
 * `(함수소스)(인자…)` 꼴의 호출식을 만든다. 함수 소스는 우리 코드에 적힌 상수이고,
 * 바뀌는 값은 모두 인자로만 들어간다.
 */
export function buildCall(fnSource: string, args: readonly JsonValue[]): string {
  return `(${fnSource})(${args.map(embedValue).join(', ')})`;
}
