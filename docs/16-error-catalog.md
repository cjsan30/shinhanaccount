# 발생 가능한 에러 목록 (2026-12-09)

- 기준 코드: `dev` `fcbeffb` (배포본 1.6.0 / code 16 + #117~#121). 아래 26건은 모두 배포본 1.6.0에도 있다.
- 방법: 에러 종류별 탐색 4명(크래시·예외, 데이터 오류, 기기·권한, 입력 형식) → 원본 38건을 같은 원인끼리 26건으로 합침 → 항목마다 반박 검증 1명 → P0·P1 후보는 재현·정책 관점 2명 추가(3명 중 2명 이상 인정 시 유지) → P1은 Claude가 코드를 직접 다시 읽어 확인.
- 우선순위: P0 데이터 손실·크래시 / P1 잘못된 금액·집계 / P2 실패하지만 복구 가능 / P3 드묾·참고. 3명이 본 항목은 세 판정의 가운데 값.
- 판정: **확인됨** = 평범한 사용에서 경로가 끝까지 이어짐, **조건부** = 특정 기기·데이터·시점이 필요. 작업량은 Claude가 수정·테스트까지 하는 시간 추정이며 실기기 확인 시간은 뺐다.
- E27은 2026-12-11 기간 전환 실기기 확인 중 코드를 읽다가 찾아 덧붙였다(반박 검증 없음). E28은 같은 날 휴대폰에서 계획 없는 기간의 PDF를 만들어 보다가 찾았다(반박 검증 없음, 우선순위는 Claude 판단).
- 한계: 반박 검증에서 버려진 항목이 0건이다. 반박자는 우선순위를 낮추는 쪽으로 판단했다(P0 3건 → P1 1건·P2 1건·P3 1건). P2·P3은 1명만 검증했고, 조건부 항목 대부분은 실기기에서 재현하지 않았다.

## 요약

| 우선순위 | 건수 | 수정 작업량 합계 |
| --- | --- | --- |
| P0 | 0 | 0시간 |
| P1 | 8 | 12.5시간 |
| P2 | 6 | 12시간 |
| P3 | 14 | 24.5시간 |
| 합계 | 28 | 49시간 |

실기기 확인이 필요한 항목: 21건

## 목록

| ID | 우선순위 | 내용 | 판정 | 위치 | 작업량 | 실기기 | 검증 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| E01 | P1 | 결제 내역이 수백 건(가져온 결제 약 285건, 알림만 있으면 약 470건) 쌓이면 암호화 백업 저장이 RangeError로 항상 실패하고, '저장 공간 확인'이라는 엉뚱한 안내가 뜬다 | 확인됨 | `src/domain/backup.ts:24` | 1h | 필요 | 3/3 |
| E02 | P1 (탐색 P0) | [방금 가져온 내역 되돌리기]가 가져오기 직전 원장 스냅샷으로 통째로 덮어써서, 그 뒤 반영·확인 처리된 결제 알림과 사용자의 분류·수정·삭제를 함께 지움 | 확인됨 | `src/App.tsx:542` | 3h | 필요 | 3/3 |
| E08 | P1 | 카드 이용내역 가져오기에서 같은 분·같은 가맹점·같은 금액이고 승인번호만 다른 결제 두 건 중 한 건이 중복으로 처리돼 저장되지 않음 | 조건부 | `src/domain/importReconciliation.ts:41` | 2h | - | 3/3 |
| E13 | P1 | 결제 수정 화면의 분류 목록에 사용자 지원항목이 없어, 그 항목으로 분류된 결제를 수정 저장하면 정주비·식비로 바뀜 | 조건부 | `src/features/payments/PaymentPanels.tsx:71` | 1.5h | - | 3/3 |
| E14 | P1 | 분류 필요에서 분류한 결제나 직접 입력 때 항목을 골라 저장한 결제의 금액을 [수정 · 분류 변경]에서 올려도, 지원금 반영 금액은 예전 값으로 남아 사용액이 적게 잡힘 | 확인됨 | `src/domain/ledger.ts:125` | 1.5h | - | 3/3 |
| E15 | P1 | 결제 알림으로 바로 자동 분류된 결제의 상호명·금액·시각을 고치면 카드 출처 정보가 사라져, 이후 카드 이용내역을 가져올 때 같은 결제가 한 번 더 분류 결제로 들어가 이중 차감됨 | 확인됨 | `src/domain/importReconciliation.ts:41` | 1h | - | 3/3 |
| E24 | P1 | 결제 알림 본문 어디든(가맹점 이름 포함) '이자'·'잔액'·'입금'·'출금'·'이체'·'취소'·'환불'이 들어 있으면 정형 [신한체크승인] 알림이라도 통째로 버려진다(예: 'OO이자카야') | 확인됨 | `android/…/SmsBridgePlugin.kt:200` | 1.5h | 필요 | 3/3 |
| E28 | P1 | 이번 기간 계획이 확정되지 않았을 때(11일 이후 새 계획 등록 전) 사용보고서 PDF 첫 장 요약에 지난 계획의 총 지원금·항목별 계획·잔액이 그대로 들어감. `docs/00` 결정은 `사용 0원 · 확정된 계획 없음` | 확인됨 | `src/App.tsx:318` | 1h | 필요 | - (#167에서 수정, 휴대폰 확인) |
| E03 | P2 (탐색 P1) | 결제 알림 연도를 처리 시점의 기기 연도로 붙여, 12/31 결제 알림이 1/1 이후에 처리되면 이듬해 날짜가 되어 원장에 들어가지 않고 큐에서 지워짐 | 조건부 | `android/…/SmsBridgePlugin.kt:142` | 2.5h | 필요 | 3/3 |
| E06 | P2 (탐색 P0) | 사용보고서 화면을 열 때 첨부를 통째로 base64로 받아 Uint8Array.from(문자열)로 디코딩해, 메모리가 적은 기기에서 20MB에 가까운 첨부 하나로 렌더러나 플러그인 스레드가 OOM으로 죽고 앱이 종료될 수 있음 | 조건부 | `android/…/EvidenceVaultPlugin.java:52` | 3h | 필요 | 3/3 |
| E09 | P2 (탐색 P1) | 기기 시간대가 한국이 아니면 결제 수정 저장 시 결제 시각이 시간대 차이만큼 밀리고(누적), 입출금내역 행 시각도 기기 시간대로 계산됨 | 조건부 | `src/domain/ledger.ts:123` | 2h | 필요 | 3/3 |
| E16 | P2 | 지난 기간(10일 이전) 결제 알림을 11일 이후에 처리하면 원장에 넣지 않고 큐에서 지워 기록이 조용히 사라짐 | 조건부 | `src/domain/approvalSync.ts:41` | 2.5h | 필요 | 3/3 |
| E18 | P2 | 앱이 뒤에 살아 있을 때 결제 반영 중 예산 경고를 띄우면 NotificationBridge.show의 cancelAll()이 방금 게시된 결제 알림까지 포함해 결제·충전 알림을 모두 지움 (2026-12-03 결정 위반) | 조건부 | `android/…/NotificationBridgePlugin.java:77` | 1.5h | 필요 | 1/1 |
| E19 | P2 | [신한카드 앱 열기]가 여는 com.shcard.smartpay가 manifest의 <queries>에 없어서, Android 11 이상에서는 SOL페이가 깔려 있어도 Play 스토어 페이지가 열림 | 확인됨 | `android/app/src/main/AndroidManifest.xml:6` | 0.5h | 필요 | 1/1 |
| E04 | P3 | 정형 승인 알림의 금액이 Int 범위를 넘거나 쉼표뿐이면 parseApproval의 toInt()가 NumberFormatException을 던져 알림 리스너(앱 프로세스)가 종료됨 | 조건부 | `android/…/SmsBridgePlugin.kt:146` | 1h | - | 1/1 |
| E05 | P3 (탐색 P0) | Keystore·Tink 키셋을 쓸 수 없는 드문 기기 상태에서 암호화 설정 생성 예외를 잡지 않아, 앱 시작(getConfiguration)과 모든 앱 알림 수신 때 프로세스가 강제 종료됨 | 조건부 | `android/…/ShinhanMessageNotificationListener.kt:88` | 2.5h | 필요 | 3/3 |
| E07 | P3 | 계획표 [스크린샷 읽기]가 큰 사진을 축소 없이 메인 스레드에서 원본 해상도로 디코드함(초고해상도 사진에서 수 초 멈춤, 드물게 메모리 부족 종료 가능) | 조건부 | `android/…/PolicyOcrPlugin.java:84` | 2h | 필요 | 1/1 |
| E10 | P3 | acknowledgeQueue가 SMS_QUEUE_LOCK 없이 읽고-쓰기(apply)를 해, 확인 처리 순간 같은 대기열에 들어온 새 결제가 지워지고 processed_sms_ids 때문에 다시 들어오지 않음 | 조건부 | `android/…/SmsBridgePlugin.kt:412` | 1.5h | 필요 | 1/1 |
| E11 | P3 (탐색 P2) | 저장소 오류 화면의 [다시 시도](WebView 새로고침)가 네이티브에 남은 SQLite 연결 때문에 'Connection already exists'로 다시 실패함 (뒤로 가기로 앱을 끝내고 다시 열면 복구됨) | 조건부 | `src/native/encryptedStore.ts:27` | 2h | 필요 | 1/1 |
| E12 | P3 | getEffectivePolicy가 호출할 때마다 새 policy·period 객체를 돌려줘서, App이 렌더될 때마다(키 입력, 토스트, 1분 타이머) 위젯 갱신·네이티브 예산 상태 쓰기·승인 리스너 재등록이 반복됨 | 확인됨 | `src/domain/policy.ts:258` | 1.5h | 필요 | 1/1 |
| E17 | P3 | 결제·충전 알림 반영이 저장(await repository.save)을 기다리는 사이에 사용자가 한 분류·삭제·합치기를 알림 결과가 덮어써 조용히 되돌림 | 조건부 | `src/App.tsx:374` | 2.5h | 필요 | 1/1 |
| E20 | P3 (탐색 P2) | Android 10~14(minSdk 29~34)에서는 강제 종료 복구 안내가 나오지 않고, 알림 리스너 바인딩 끊김은 감지·재연결하지 않는다(설정 허용 여부만 확인) | 조건부 | `android/…/SmsBridgePlugin.kt:590` | 2.5h | 필요 | 1/1 |
| E21 | P3 | 새 정책 기간(11일)이 시작된 뒤 앱을 열기 전까지 홈 위젯이 이전 기간 잔액을 계속 보여 줌 (네이티브 경고 누락은 정책대로라 해당 없음) | 조건부 | `android/…/SmsBridgePlugin.kt:92` | 2.5h | 필요 | 1/1 |
| E22 | P3 | '지원 대상 아님' 모드에서만, 처리 중에 도착한 결제 이벤트가 버려지고 그 결제 알림까지 지워져 다음 화면 전환·결제 때까지 반영이 늦어짐 | 조건부 | `src/features/payments/useApprovalSync.ts:17` | 1h | 필요 | 1/1 |
| E23 | P3 | 증빙 저장 중 저장공간이 바닥나 쓰기가 실패하면 쓰다 만 파일이 files/evidence에 남고, 앱 안에서는 지울 방법이 없음 | 조건부 | `android/…/EvidenceVaultPlugin.java:307` | 1.5h | 필요 | 1/1 |
| E25 | P3 | 직접 등록·결제 수정·취소 금액 칸에 소수(예: 0.5)를 넣으면 0원 결제가 저장되거나 소수 취소 금액이 반영됨 | 조건부 | `src/App.tsx:686` | 1.5h | - | 1/1 |
| E26 | P3 | 영수증 OCR이 2자리 연도 날짜('26/12/09')를 읽지 못하고, 연도 없는 날짜는 기기의 현재 연도를 붙여 해가 바뀐 뒤 다음 해 날짜로 제시함 | 조건부 | `src/domain/receiptOcr.ts:36` | 1.5h | - | 1/1 |
| E27 | P3 | 앱을 열 때 안내 두 개가 거의 동시에 나오면(예: 지난 기간 결제 기록 E16과 이전 기간 PDF 정리) 나중 안내가 먼저 안내를 바로 덮어써 먼저 것은 거의 보이지 않고, 먼저 안내의 3.2초 타이머가 나중 안내도 일찍 지움 | 조건부 | `src/App.tsx:197` | 1h | 필요 | - (#168에서 수정, 휴대폰 확인) |

## P1 수정 방향

### E01 결제 내역이 수백 건(가져온 결제 약 285건, 알림만 있으면 약 470건) 쌓이면 암호화 백업 저장이 RangeError로 항상 실패하고, '저장 공간 확인'이라는 엉뚱한 안내가 뜬다

backup.ts:24의 toBase64를 0x8000 단위로 나눠 변환하는 방식으로 바꾼다. 방법은 native/fileExport.ts의 bytesToBase64 로직을 domain 쪽 순수 유틸로 옮겨 두 곳에서 함께 쓰는 것이다(domain이 native를 import하지 않도록 한다). backup.test.ts에는 가상 결제 수천 건(예: 암호문 50만 바이트 이상)으로 암호화와 복호화 왕복 테스트를 추가한다. 필요하면 fromBase64(25줄)도 큰 입력에서 성능을 확인한다. BackupRestore.tsx:23의 catch는 모든 오류에 '저장 공간 확인'을 표시하므로 안내 문구를 다듬을지 함께 검토한다. 다만 문구를 바꾸려면 사용자 승인을 받고 docs/00에 기록해야 한다. 기기 확인 항목은 docs/10에 '결제 수백 건 이상 상태에서 백업 저장·복원'으로 추가한다.

### E02 [방금 가져온 내역 되돌리기]가 가져오기 직전 원장 스냅샷으로 통째로 덮어써서, 그 뒤 반영·확인 처리된 결제 알림과 사용자의 분류·수정·삭제를 함께 지움

스냅샷 교체 대신 '이번 가져오기가 바꾼 것'만 되돌리도록 바꾼다. 예를 들어 importCardTransactions/importBankTransactions 결과에서 새로 추가한 entry id 목록과 병합으로 바뀐 기존 entry의 이전 값을 함께 보관하고, undo 때 현재 ledgerRef.current에서 추가분을 빼고 병합 대상만 이전 값으로 되돌린다(domain/에 순수 함수 undoImport(ledger, importDelta)와 테스트를 추가한다). 이게 무거우면 최소 조치로 processPendingApprovals 반영·분류·삭제·수정·restoreBackup 때 setUndoImportLedger(null)을 호출해 되돌리기 버튼을 없앤다. 다만 이 방법은 사용자에게 보이는 동작을 바꾸므로 사용자 승인과 decisions 기록이 필요하다. App.importUndo.test.tsx에 '가져오기 → 결제 알림 반영 → 되돌리기 후 알림 결제가 남는지' 테스트를 추가한다.

### E08 카드 이용내역 가져오기에서 같은 분·같은 가맹점·같은 금액이고 승인번호만 다른 결제 두 건 중 한 건이 중복으로 처리돼 저장되지 않음

importReconciliation.ts:41에서 시각·금액·상호 비교 절의 적용 범위를 좁힌다. (a) 같은 가져오기 배치에서 들어온 행끼리, 또는 둘 다 승인번호가 있는 카드 파일 출처(excel 등)끼리는 이 절을 적용하지 않고 id·승인번호로만 중복을 판단한다. (b) 알림/SMS 기록과 파일 행을 맞출 때는 기존 항목 하나가 배치에서 최대 한 행에만 소비되게 한다. 그러면 알림 한 건과 쌍둥이 엑셀 두 행을 가져왔을 때 하나는 합쳐지고 하나는 새로 저장된다. PDF는 승인번호가 합성값이므로 PDF와 엑셀 사이의 교차 중복은 기존처럼 1:1 소비로 처리한다. importReconciliation.test.ts에 다음 세 테스트를 추가한다: 같은 배치의 쌍둥이 결제 두 건 저장, 알림 1건과 쌍둥이 엑셀 2행이면 1건 병합·1건 신규, 같은 파일 재가져오기면 2건 모두 중복.

### E13 결제 수정 화면의 분류 목록에 사용자 지원항목이 없어, 그 항목으로 분류된 결제를 수정 저장하면 정주비·식비로 바뀜

PaymentEdit에 items(getPolicyItems(policy) = allPolicyItems)를 prop으로 넘겨 select 옵션·defaultValue·save 조회를 모두 그 목록으로 바꾼다. 결제의 category가 목록에 없으면 'food'로 대체하지 말고 기존 bucket/category를 그대로 유지하는 옵션(예: '현재 분류 유지')을 기본값으로 둔다. 같은 김에 App.tsx:807 PaymentDetail에도 recent 패널(806행)처럼 custom 라벨을 합친 categoryNames를 넘긴다. custom 항목 결제를 메모만 수정해도 bucket·category가 유지되는지 확인하는 테스트를 추가한다.

### E14 분류 필요에서 분류한 결제나 직접 입력 때 항목을 골라 저장한 결제의 금액을 [수정 · 분류 변경]에서 올려도, 지원금 반영 금액은 예전 값으로 남아 사용액이 적게 잡힘

updateLedgerEntry에서 금액이 바뀌면 supportAmount를 다시 정해야 한다. - 기존 supportAmount가 이전 남은 결제 금액과 같았다면(전액 반영) supportAmount를 undefined로 지우거나 새 남은 금액으로 맞춘다. - 일부만 반영 중이었다면 예전 값을 유지하되 새 남은 금액으로 자르고 supportAmountReviewRequired=true와 previousSupportAmount를 남겨 재확인을 안내한다. 일부 반영 건을 어떻게 다룰지는 사용자 결정이 필요할 수 있다. ledger.test.ts에 reclassifyUndecided를 거친 항목의 금액을 올리고 내리는 테스트를 추가한다.

### E15 결제 알림으로 바로 자동 분류된 결제의 상호명·금액·시각을 고치면 카드 출처 정보가 사라져, 이후 카드 이용내역을 가져올 때 같은 결제가 한 번 더 분류 결제로 들어가 이중 차감됨

updateLedgerEntry(ledger.ts:120-137)에서 source를 'manual'로 덮어쓰기 전에 reclassifyUndecided(198줄)처럼 `importOrigins: transactionOrigins(candidate)`를 보존한다. 이렇게 하면 수정 전 출처(알림 id, 카드 끝4, 원래 상호·시각·금액)가 남아 reconcileImportedEntries 41줄의 출처 일치 비교와 53줄 crossSource가 다시 동작한다. ledger.test.ts에 다음 테스트를 추가한다. ① 알림 자동 분류 → 상호명 수정 → 카드 가져오기에서 duplicates 1. ② 분류 필요 경유 경로 회귀 확인. ③ 은행 출처 항목을 수정해도 은행 출처가 유지되는지. 이미 수정되어 출처를 잃은 기존 데이터는 복구할 수 없으므로 필요하면 current_state에 알린다.

### E24 결제 알림 본문 어디든(가맹점 이름 포함) '이자'·'잔액'·'입금'·'출금'·'이체'·'취소'·'환불'이 들어 있으면 정형 [신한체크승인] 알림이라도 통째로 버려진다(예: 'OO이자카야')

parseApprovalReview 200행에서 bankNoticeRegex·'취소'·'환불' 검사를 directMarker가 없을 때만 적용하거나, 검사 대상에서 가맹점 부분(approvalRegex 7번 그룹 또는 approvalMerchantRegex 값)을 빼고 검사한다. 또는 리스너 158-161행에서 parseApproval(approvalRegex)이 성공하면 review 필터와 상관없이 승인으로 넣도록 순서를 바꾼다. SmsApprovalParserTest에 '[신한체크승인] ... 테스트이자카야' 승인 테스트를 추가하고, 170행 '출금 1,230원' 거름 테스트는 그대로 통과하는지 확인한다. docs/10-device-verification-checklist.md에 실기기 확인 항목을 추가한다.

## 빠진 곳 점검에서 새로 나온 후보 (검증 안 됨)

아래는 점검 담당 1명이 찾은 것으로, 반박 검증을 거치지 않았다.

- [P2] 권한 제한 암호(소유자 암호)만 걸린 거래증빙 PDF를 첨부하면 사용보고서 생성이 항상 실패하고 영어 오류가 뜸. 경로: EvidenceExport.tsx:185 checkPdfOpens(pdf.js가 'open'으로 판정해 sourceRequiresPassword 없음) → [만들기] EvidenceExport.tsx:368 assembleEvidencePdf → assemble.ts:98-99 PDFDocument.load(ignoreEncryption 없음) → pdf-lib PDFDocument.js:57 EncryptedPDFError → 첫 품질 단계에서 예외가 그대로 전파되어 다음 단계로 가지 않음 → EvidenceExport.tsx:392에서 error.message('Input document to `PDFDocument.load` is encrypted...')를 표시. 사용자는 해당 파일을 빼야만 생성할 수 있음. 수정 약 1.5시간, 실기기 확인 필요(실제 발급 PDF).
- [P2] 카드 내역 가져오기 후 백업을 복원해도 [되돌리기]가 남아, 누르면 복원한 원장이 복원 전 원장으로 덮어써짐. 경로: applyCardExport App.tsx:524-535(setUndoImportLedger, setLatestImportSummary) → 설정 > 데이터 관리 > 백업 복원 BackupRestore.tsx:28 → restoreBackup App.tsx:485-490(undo 상태를 지우지 않음. resetSelectedData App.tsx:562는 지움) → 분류 필요 화면 App.tsx:805 ImportMergeSummary onUndo 노출 → undoLatestImport App.tsx:540-543 setLedger(undoImportLedger). 정책·규칙은 백업 값인데 원장만 예전 값이 됨. 백업 파일로 다시 복원하면 되돌릴 수 있음. 수정 약 1시간, 실기기 확인 불필요.
- [P3] 경고 기준 프리셋을 '빠른 경고'(40·70)에서 '여유'(70·90)로 바꾸면 [69,90]이 저장됨. 경로: 설정 > 카드·알림 > 경고 기준 [변경] > [여유] → AlertThresholdSettings.tsx:12 apply가 onChange(0,70)를 먼저 부름 → App.tsx:443-444 → budget.ts:151-152 clampAlertThreshold에서 min(70, 70-1)=69 → 이어서 onChange(1,90) → [69,90]. 임시 node 스크립트로 재현함(9가지 전환 중 이 경우만 해당). 프리셋 선택 표시가 사라지고 69%에서 경고가 울림. 다시 누르면 [70,90]이 됨. 수정 약 0.5시간, 실기기 확인 불필요.
- [P3] 증빙 화면의 결제 시각 표시가 기기 시간대를 따름. 거래증빙 결제 선택 목록과 영수증 후보 시각(EvidenceExport.tsx:470의 toLocaleString에 timeZone 없음), toStatementRows의 time(statementImport.ts:10 getHours)이 해당한다. 기기 시간대가 한국이 아니면 다른 화면(Asia/Seoul 고정)과 시각이 다르게 보이고, 입출금내역 표의 날짜와 시각 기준이 서로 섞임. 수정 약 1시간, 실기기 확인 불필요.

## 아직 충분히 보지 않은 영역

| 가능성 | 영역 | 볼 곳 |
| --- | --- | --- |
| 높음 | 사용보고서 PDF 조립(assemble.ts) — 거래증빙 PDF 직접 복사 경로 | assemble.ts:98-103(item.kind==='pdf' && section!=='statement' && !pdfDpi && !sourceRequiresPassword 분기). EvidenceExport.tsx:185-189(첨부 때 open 판정), EvidenceExport.tsx:368-392(생성 오류 문구). 은행·카드사가 발급하는 이체확인증·거래확인서 PDF에는 권한 제한 암호화가 흔하다. 이런 PDF를 거래증빙으로 첨부하고 [사용보고서 만들기]를 눌러 재현한다. 고치는 방향: load에 ignoreEncryption을 주거나, 실패하면 rasterize(renderPdf) 경로로 대신 그리기. assemble.test.ts에 암호화 PDF 픽스처를 추가한다. |
| 높음 | 백업 복원 경로(restoreBackup)와 메모리에 남은 되돌리기 상태 | App.tsx:485-490 restoreBackup, App.tsx:540-556 undoLatestImport, App.tsx:562(초기화 때는 지우는 상태 목록), App.tsx:805 onUndo 노출 조건. App.importUndo.test.tsx에 '가져오기 → 복원 → 되돌리기' 시나리오를 추가해 확인한다. |
| 중간 | 예산 경고 기준 설정(AlertThresholdSettings) 프리셋 적용 순서 | AlertThresholdSettings.tsx:12 apply. 고치는 방향: 두 값을 한 번에 넘기는 onChangeBoth를 두거나 순서를 값에 따라 바꾸기. budget.ts:149 clampAlertThreshold, App.tsx:443. |
| 중간 | PDF 미리보기·생성 파이프라인의 메모리와 취소(preview.ts, PdfPreview.tsx, render.ts 전체) | preview.ts:14-29(Blob 누적, task.destroy 순서). PdfPreview.tsx:18의 pages URL 해제 여부(EvidenceExport에서 revokeObjectURL를 하는지). render.ts:46,134의 createImageBitmap(file) 원본 해상도 디코드. 실기기에서 영수증 40장 이상과 입출금내역 10쪽으로 생성·미리보기를 하며 메모리를 측정한다. |
| 중간 | 자동 분류 규칙 관리 화면(RuleManager)과 규칙 우선순위·네이티브 스냅샷 | RuleManager.tsx:23-37 save(편집 중 충돌), merchantRules.ts:31-32 compareRulePriority(복원한 규칙에 createdAt이 없으면 localeCompare에서 TypeError가 날 수 있음), App.tsx:313 alertCategories, ledger.ts:109·201과 SmsBridgePlugin.kt:90-112 consumeBudgetAlert의 한도 계산 차이, nativeBudgetVectors.test.ts의 범위. |
| 중간 | 기기 시간대에 따른 표시·입출금내역 시각(toStatementRows, 증빙 화면의 결제 시각) | statementImport.ts:10. EvidenceExport.tsx:470의 두 toLocaleString(거래증빙 select option, sameDayPayments의 small). statementLedgerMatch.ts가 row.time을 쓰는지 확인한다. vitest에서 TZ=America/New_York으로 재현한다. |
| 낮음 | 정책 시작·입금 시점과 네이티브 경고 범위(DepositStart, PlanScreen, getNativeAlertRange) | budget.ts:107-122. SmsBridgePlugin.kt:51-57 isApprovalInPolicyPeriod(날짜 단위 비교). DepositStart.tsx:27-31 pickDate(당일 결제가 없으면 바로 확정). PlanScreen.tsx:21 amountOf(custom 금액 조회 키). |
| 낮음 | 영수증 OCR 금액 파싱의 줄바꿈 흡수(receiptOcr.ts 금액 부분) | receiptOcr.ts:46-54(labelled 정규식의 \s, bare의 4~6자리 숫자에 연도·시각이 섞이는 문제). receiptOcr.test.ts에 다줄 픽스처를 추가한다. |
| 낮음 | 설정·접근성·온보딩 보조 UI(SwipeDeleteRow, SpotlightGuide, BottomSheet, SettingsPanels, DashboardScreen) | SwipeDeleteRow.tsx:58-65(터치와 클릭이 겹칠 때), DashboardScreen.tsx:103(초과 사용 시 음수 표시 문구가 정책과 맞는지), SettingsPanels.tsx:12-18(mailto 본문 길이 제한). |
| 낮음 | 검증 빌드 전용 코드(VerifyToolsPanel, VerificationPanel, verifyTools, benchmark, 디버그 소스셋 VerifyToolsPlugin) | 더 볼 필요 없음. 굳이 본다면 App.tsx:83-88의 internal 모드 분기가 릴리스 빌드에서 확실히 빠지는지만 확인한다. |
