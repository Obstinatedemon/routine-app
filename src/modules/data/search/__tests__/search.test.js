import { MAX_RESULTS, highlight, itemPlace, searchNotes } from 'data/search';

const base = { updatedAt: 1, deleted: false, kind: 'task', done: false, category: 'personal' };
const items = [
  { ...base, id: 'a', scope: 'day', scopeKey: '2026-12-14', date: '2026-12-14', text: 'Call the dentist' },
  { ...base, id: 'b', scope: 'block', scopeKey: 'gym_2026-12-12', blockKey: 'gym', date: '2026-12-12', text: 'Leg day', remark: 'Knee felt sore' },
  { ...base, id: 'c', scope: 'month', scopeKey: '2026-12', text: 'Pay rent', before: ['Check bank balance'] },
  { ...base, id: 'd', scope: 'global', scopeKey: 'global', text: 'Learn guitar', after: ['Note the chords'] },
  { ...base, id: 'e', scope: 'day', scopeKey: '2026-12-15', date: '2026-12-15', text: 'Dentist old', deleted: true },
  { ...base, id: 'f', scope: 'year', scopeKey: '2027', text: 'Run a dentist-free year' }
];
const schedule = {
  id: 'v', updatedAt: 1, deleted: false, effectiveFrom: '2026-11-20',
  blocks: [
    { id: 'g', key: 'gym', title: 'Gym', start: '08:00', end: '09:00', days: [1], category: 'gym', detail: 'Bring the knee strap' },
    { id: 'r', key: 'read', title: 'Read', start: '21:00', end: '22:00', days: [0], category: 'learning' }
  ],
  dayDetails: { 1: { gym: 'Push day', food: 'Paneer and rice' }, 2: { gym: 'Pull day' } }
};
const logs = [
  { id: 'l1', updatedAt: 1, deleted: false, date: '2026-12-13', blockKey: 'read', status: 'skipped', remark: 'Too tired, knee pain' },
  { id: 'l2', updatedAt: 1, deleted: false, date: '2026-12-11', blockKey: 'gym', status: 'done', remark: 'Great session' }
];
const run = (q) => searchNotes(q, { items, schedule, logs });

describe('searchNotes (RT-22)', () => {
  it('needs two letters', () => {
    expect(run('')).toEqual([]);
    expect(run(' d ')).toEqual([]);
    expect(run('de').length).toBeGreaterThan(0);
  });

  it('finds tasks by text, ignoring case and deleted ones, newest first', () => {
    expect(run('DENTIST').map((r) => [r.id, r.place])).toEqual([
      ['item_f', '2027'], ['item_a', 'Mon 14 Dec']
    ]);
  });

  it('finds task remarks and steps, showing the task as the title', () => {
    expect(run('sore')[0]).toMatchObject({ kind: 'task', title: 'Leg day', place: 'Gym · Sat 12 Dec', text: 'Knee felt sore' });
    expect(run('bank')[0]).toMatchObject({ title: 'Pay rent', place: 'December 2026', text: 'Check bank balance' });
    expect(run('chords')[0]).toMatchObject({ title: 'Learn guitar', place: 'Anytime' });
  });

  it('finds remarks on blocks, timetable notes and day details', () => {
    expect(run('knee').map((r) => [r.kind, r.title, r.place, r.text])).toEqual([
      ['remark', 'Read', 'Skipped · Sun 13 Dec', 'Too tired, knee pain'],
      ['task', 'Leg day', 'Gym · Sat 12 Dec', 'Knee felt sore'],
      ['block', 'Gym', 'Week timetable', 'Bring the knee strap']
    ]);
    expect(run('session')[0]).toMatchObject({ place: 'Done · Fri 11 Dec' });
    expect(run('day').filter((r) => r.kind === 'block').map((r) => [r.title, r.place, r.text])).toEqual([
      ['Gym', 'Mondays', 'Push day'], ['Gym', 'Tuesdays', 'Pull day']
    ]);
    expect(run('paneer')[0]).toMatchObject({ title: 'Food note', place: 'Mondays' });
    expect(run('read').map((r) => r.id)).toContain('block_read');
  });

  it('splits the text around the match and caps the list', () => {
    expect(run('felt')[0].parts).toEqual({ before: 'Knee ', match: 'felt', after: ' sore' });
    expect(highlight('abc', 'x')).toEqual({ before: 'abc', match: '', after: '' });
    const many = Array.from({ length: 60 }, (_, i) => ({ ...base, id: `m${i}`, scope: 'global', scopeKey: 'global', text: `Note ${i}` }));
    expect(searchNotes('note', { items: many })).toHaveLength(MAX_RESULTS);
  });

  it('names a block task’s block, or says Block when the timetable lost it', () => {
    expect(itemPlace(items[1], new Map())).toBe('Block · Sat 12 Dec');
  });
});
