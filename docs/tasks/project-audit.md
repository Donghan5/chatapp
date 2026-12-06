# 프로젝트 검증 결과와 작업 우선순위

검증 범위는 `fix/local-signup` 브랜치의 `79a062b`와 당시 작업 트리 변경이다.

**공개 전 최우선 작업은 메시지와 채팅방의 접근 제어, API 응답의 비밀번호 해시 제거다.** [AGENTS.md](../../AGENTS.md)는 CI 정비를 첫 PR로 제안하지만, 현재 코드에서 확인한 비공개 대화와 계정 정보의 노출 위험을 먼저 다룬다.

## 작업 목록

- [ ] **P0 · 접근 제어와 민감정보.** 메시지 기록 조회와 생성에 인증 가드가 없다. 채팅방 상세 조회, 초대, Socket.IO 구독과 전송에도 멤버십 검사가 빠져 있다. 메시지 기록은 발신자 엔티티 전체를 반환하며, 기본 조회 대상에 `passwordHash`가 포함된다. HTTP와 Socket.IO에 같은 멤버십 정책을 적용하고, 미인증 요청과 비회원 요청의 거부, 회원 요청의 성공, 중첩 사용자 응답에서 해시 제외를 검증한다. [메시지 컨트롤러](../../app/backend/src/messages/messages.controller.ts) · [메시지 서비스](../../app/backend/src/messages/messages.service.ts) · [사용자 엔티티](../../app/backend/src/users/entities/user.entity.ts) · [채팅방 컨트롤러](../../app/backend/src/chat-rooms/chat-room.controller.ts) · [채팅 게이트웨이](../../app/backend/src/chat/chat.gateway.ts)
- [ ] **P1 · CI 정비.** 현재 CI는 Node 16에서 루트의 placeholder `npm test`만 실행한다. `npm ci`, 세 워크스페이스 빌드, 백엔드 Jest, 프런트 타입 검사를 CI에 연결하고 P0 회귀 테스트를 포함한다. [CI 설정](../../.github/workflows/main.yml)
- [ ] **P1 · 메시지 저장 신뢰성.** 메시지는 DB 저장 전에 브로드캐스트되며 실시간 이벤트에 메시지 ID가 없다. 저장이 실패하면 화면에 보였던 메시지가 새로고침 후 사라질 수 있다. 저장 성공 후 영속 ID를 포함해 브로드캐스트하고 발신자에게 ACK를 반환한다. 이어서 재시도 중복 방지와 재접속 동기화를 구현한다. [채팅 게이트웨이](../../app/backend/src/chat/chat.gateway.ts)
- [ ] **P2 · 로컬 채팅과 API 연결.** Vite의 Socket.IO 프록시가 빠져 있고 프런트가 호출하는 DM 생성과 참가자 추가 경로가 백엔드 라우트와 맞지 않는다. 로컬 브라우저에서 DM 시작, 방 참여, 실시간 송수신까지 확인한다. [Vite 설정](../../app/frontend/vite.config.ts) · [프런트 채팅 API](../../app/frontend/src/features/chat/api/chatApi.ts)

## 실행 결과

| 검증 | 결과 |
| --- | --- |
| 백엔드 빌드, 프런트 Vite 번들, 공용 타입 컴파일 | 모두 통과 |
| `npm test -w backend -- --runInBand` | 44개 통과, 8개 실패. 가입 HTTP 테스트는 임시 포트를 허용한 재실행에서 통과했다. 친구 서비스의 기대값·fixture 불일치 5개와 채팅·친구 테스트의 Nest 의존성 모킹 누락 3개가 남았다. |
| 프런트 타입 검사 | 오류 17개. 공용 타입 프로젝트 참조 오류 16개와 `LandingPage`의 `onStart` 누락 1개다. |

기존 설치 의존성으로 검증했다. 깨끗한 체크아웃에서의 `npm ci`, 실제 DB·Kafka·Redis를 사용하는 메시지 흐름, Docker 이미지와 k8s 배포는 미검증이다. 접근 제어와 해시 노출 위험은 코드에서 확인했으며 실제 데이터 노출 여부는 미확인이다.
