import { describe, expect, it } from 'vitest';
import { dismissNotice, enqueueNotice, type Notice } from './noticeQueue';

describe('notice queue', () => {
  it('keeps a second notice waiting behind the shown one instead of replacing it (E27)', () => {
    let queue: Notice[] = [];
    queue = enqueueNotice(queue, '지난 기간 결제 1건을 지난 기간 내역에 기록했습니다.', 1);
    queue = enqueueNotice(queue, '새 기간이 시작되어 이전 기간 PDF 자료 1개를 정리했습니다.', 2);
    expect(queue.map((notice) => notice.text)).toEqual(['지난 기간 결제 1건을 지난 기간 내역에 기록했습니다.', '새 기간이 시작되어 이전 기간 PDF 자료 1개를 정리했습니다.']);
    queue = dismissNotice(queue, 1);
    expect(queue).toEqual([{ id: 2, text: '새 기간이 시작되어 이전 기간 PDF 자료 1개를 정리했습니다.' }]);
  });

  it('keeps the same text right behind itself once', () => {
    let queue = enqueueNotice([], '결제 내역을 수정했습니다.', 1);
    queue = enqueueNotice(queue, '결제 내역을 수정했습니다.', 2);
    expect(queue).toEqual([{ id: 1, text: '결제 내역을 수정했습니다.' }]);
    queue = enqueueNotice(queue, '백업을 저장했습니다.', 3);
    queue = enqueueNotice(queue, '결제 내역을 수정했습니다.', 4);
    expect(queue.map((notice) => notice.id)).toEqual([1, 3, 4]);
  });

  it('ignores a timer for a notice that is no longer shown', () => {
    const queue = [{ id: 2, text: 'b' }, { id: 3, text: 'c' }];
    expect(dismissNotice(queue, 1)).toBe(queue);
    expect(dismissNotice(queue, 3)).toBe(queue);
    expect(dismissNotice([], 1)).toEqual([]);
  });
});
