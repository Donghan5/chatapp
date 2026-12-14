# 리뷰: Google OAuth 제거 및 로컬 회원가입 수정

- 대상: `fix/local-signup` 브랜치, 커밋 `79a062b` ("Replace Google OAuth with working local signup")
- 기준: `e4fd0f1` (main)
- 리뷰 일자: 2026-11-30
- 범위: 23개 파일, +115 / −350

## 결론

머지를 막을 버그는 없다. 이전 리뷰에서 지적한 회원가입 문제 세 가지가 모두 고쳐졌고, 각각 테스트로 확인된다.

1. 프런트와 백엔드의 필드 불일치: 프런트가 `pass`를 보내는데 백엔드는 `passwordHash`를 읽어서 `bcrypt.hash(undefined)`가 실행되던 문제
2. 가입 응답에 토큰이 없던 문제
3. 가입 응답에 비밀번호 해시가 노출되던 문제

아래 발견 사항 1~3번은 작은 수정이라 같은 브랜치에서 처리하길 권장한다.

## 실행한 검증

| 확인 | 결과 |
|---|---|
| `cd app/backend && npx jest` (전체) | 실패 suite 6 → **4**, 통과 테스트 28 → **39** (8 실패 / 47) |
| `npx jest --testPathPatterns auth` | 11개 모두 통과 |
| `npm run build -w backend` / `-w frontend` | 둘 다 exit 0 |
| `cd app/frontend && npx tsc --noEmit -p .` | `SignUpForm.tsx`의 TS2353 해결. TS6305를 제외하면 남은 오류는 `App.tsx`의 TS2741(`onStart` 누락) 하나이고, 이번 변경과 무관 |
| Google 관련 참조 검색 (`.env*` 제외) | `user.entity.ts`의 `socialId` 컬럼만 남음 |
| `npm ci` | lockfile과 `package.json` 일치. Google 관련 패키지 제거 확인 |

남은 jest 실패 4개는 모두 auth와 무관하다.

| suite | 실패 원인 |
|---|---|
| `friends/friends.service.spec.ts` | 기대값 불일치 5건 |
| `friends/friends.controller.spec.ts` | `FriendRepository` provider를 mock하지 않음 |
| `chat/chat.service.spec.ts` | `KAFKA_SERVICE` provider를 mock하지 않음 |
| `chat/chat.gateway.spec.ts` | `ChatService` provider를 mock하지 않음 |

chat gateway suite는 원래 `src/...` 경로를 찾지 못해 실행조차 되지 않았다. `moduleNameMapper`가 추가되면서 실행은 되지만 mock이 없어 실패한다. 이번 변경이 새로 깨뜨린 것이 아니라, 가려져 있던 문제가 드러난 것이다.

## 잘 된 점

- **입력 검증:** `RegisterDto`와 `ValidationPipe({ whitelist: true })`를 쓴다. 클라이언트가 보낸 `provider`, `profileCompleted` 같은 필드는 제거되며, HTTP 테스트로 확인한다.
- **응답 형태:** `register`가 해시를 뺀 `{ accessToken, user }`를 반환하므로 가입 직후 바로 로그인 상태가 된다. 해시가 응답에 없다는 것도 테스트로 확인한다.
- **bcrypt 72바이트 제한:** bcrypt는 72바이트를 넘는 비밀번호를 조용히 잘라서 저장한다. 이런 비밀번호는 400으로 거부하며, 멀티바이트 문자로 테스트한다.
- **jest 경로 매핑:** `moduleNameMapper`로 `src/...` import 경로 문제가 해결됐다. AGENTS.md §7.1 첫 PR의 일부가 처리됐다.
- **`?token=` 처리 제거:** `LoginPage`에서 URL 쿼리로 JWT를 받던 코드가 Google 제거와 함께 빠졌다.
- **작업 방식:** 작업 브랜치에서 커밋했고, 커밋에는 관련 파일만 들어갔다. AGENTS.md §8 절차와 맞다.

## 발견 사항

### 1. email 대소문자를 구분함 (권장 수정)
- 위치: `app/backend/src/auth/auth.service.ts`, `app/backend/src/auth/local.service.ts`
- email을 소문자로 바꾸거나 trim하지 않는다. 그래서 `A@x.com`과 `a@x.com`이 별개 계정으로 가입되고, 로그인할 때도 가입 때와 똑같은 대소문자를 입력해야 한다.
- 원래 있던 문제지만, 이번에 회원가입이 실제로 동작하게 되면서 사용자에게 드러난다.
- 수정안: `register`와 `validateUser` 양쪽에서 `email.trim().toLowerCase()`를 적용한다.
- 이미 대소문자가 섞인 데이터가 DB에 있는지는 확인하지 못했다(DB 접근 제한).

### 2. 중복 email에 401을 반환함 (원래 있던 문제)
- 위치: `app/backend/src/users/users.service.ts` `createUser`
- unique 위반(23505)을 `UnauthorizedException`으로 바꿔 던진다. 그래서 가입 화면에서 이메일 중복이 인증 실패처럼 보인다.
- 수정안: 409 `ConflictException`으로 바꾸고, 이 경로의 테스트를 추가한다.

### 3. 비밀번호 최소 길이가 없음 (정책 결정)
- 위치: `app/backend/src/auth/dto/register.dto.ts`
- `@IsNotEmpty()`만 있어서 1글자 비밀번호도 통과한다.
- 수정안: `@MinLength(8)` 정도를 추가하고, 프런트에도 같은 안내를 넣는다.

### 4. 기존 Google 사용자 처리가 정해지지 않음 (결정 필요)
- `provider = 'google'`이고 `passwordHash`가 null인 계정이 있다면 이렇게 막힌다.
  - `LocalService`는 `provider === 'local'`만 통과시키므로 로그인할 수 없다.
  - 같은 email로 다시 가입하면 unique 제약에 걸린다.
- 이런 계정이 실제로 있는지는 확인하지 못했다(DB 접근 제한).
- 처리 방식(비밀번호 재설정 경로 등)을 사용자가 결정하고, PR 본문에 기록해야 한다.
- `socialId` 컬럼은 남겨 둔다. 제거하려면 `synchronize: true` 때문에 앱이 시작될 때 컬럼과 데이터가 자동으로 삭제되므로, 반드시 마이그레이션 파일로 처리하고 적용은 사용자가 한다.

### 5. `AGENTS.md`가 일부만 갱신됨 (문서)
- §3.1은 새 플로우로 바뀌었다.
- §5.2 결과 표의 TS2353 항목과 jest 경로 문제 항목은 이제 사실이 아니므로, 위 검증 결과로 바꿔야 한다.
- `AGENTS.md`는 아직 커밋되지 않은(untracked) 상태다.

### 6. 사소한 문제
- 새 spec 파일에서 supertest의 `any` 때문에 lint 오류(`no-unsafe-*`)가 늘었다. 다만 프로젝트 전체 lint가 이미 실패하는 상태라 우선순위는 낮다.
- `SignUpForm`의 오류 박스가 `text-red-600 bg-red-500` 조합이라 글자가 거의 보이지 않는다. 원래 있던 문제지만 이번에 수정한 컴포넌트라 같이 고치기 좋다.

## 검증하지 못한 항목

- 실제 DB에 대한 가입·로그인 왕복: 테스트 전용 DB 구성이 없고, DB 접근 제한이 걸린다.
- 브라우저에서의 가입 흐름(가입 → `/dashboard` 이동 → `/auth/me` 복원)
- 기존 DB의 Google 계정 존재 여부, email 대소문자 중복 여부
