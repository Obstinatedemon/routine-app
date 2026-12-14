import { createLocalStore } from 'data/store';
import { SEED } from 'data/seed';
import { ensureBlockIds } from 'data/model';
import { categoryStats, insightQuestion, periodDays, suggestedQuestions } from 'data/insights';

const now = new Date(2026, 11, 14, 20, 0);
let store;

beforeEach(async () => {
  localStorage.clear();
  store = createLocalStore('insights');
  await store.saveSchedule(ensureBlockIds({ ...SEED, effectiveFrom: '2026-12-01' }));
});

describe('insights by category (RT-67)', () => {
  it('covers the last 7 days or this month', () => {
    expect(periodDays('week', now)).toHaveLength(7);
    expect(periodDays('month', now)).toHaveLength(14);
  });

  it('counts planned, done and skipped blocks, remarks and uploads per category', async () => {
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    await store.setBlockStatus('2026-12-12', 'gym', 'done', 'Leg day');
    await store.saveBlockLog({ id: '2026-12-10_gym', updatedAt: 1, deleted: false, date: '2026-12-10', blockKey: 'gym', status: 'skipped', at: 1,
      attachments: [{ id: 'f', name: 'watch.png', type: 'image/png', size: 1, addedAt: 1 }] });
    await store.setBlockStatus('2026-12-01', 'gym', 'done');
    const stats = await categoryStats(store, 'week', now);
    const gym = stats.find((s) => s.category === 'gym');
    expect(gym).toEqual(expect.objectContaining({ label: 'Gym', planned: 6, done: 2, skipped: 1, remarks: 1, uploads: 1 }));
    expect((await categoryStats(store, 'month', now)).find((s) => s.category === 'gym').done).toBe(3);
  });

  it('asks with the counts, and suggests follow-ups', () => {
    const s = { category: 'gym', label: 'Gym', color: '#000', planned: 6, done: 2, skipped: 1, remarks: 1, uploads: 0 };
    expect(insightQuestion(s, 'week')).toBe('Give me insights on my Gym blocks in the last 7 days: 2 of 6 done, 1 skipped, 1 remark, 0 uploads. What is working, and one thing to try?');
    expect(suggestedQuestions(s, 'month')[0]).toBe('Which days did I miss Gym this month, and why might that be?');
  });
});
