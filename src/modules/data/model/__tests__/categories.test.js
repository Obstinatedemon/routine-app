import { CATEGORIES, categoriesOf, categoryInfo, categoryKey, setCategories, tintOf } from 'data/model';

afterEach(() => setCategories(undefined));

describe('categories the owner keeps (RT-90)', () => {
  it('starts with the nine design categories', () => {
    expect(CATEGORIES).toEqual(['routine', 'gym', 'run', 'care', 'meal', 'learning', 'work', 'personal', 'sleep']);
    expect(categoriesOf(undefined)[1]).toEqual({ key: 'gym', label: 'Gym', color: '#2563eb', description: '' });
    expect(categoryInfo('gym')).toEqual({ label: 'Gym', color: '#2563eb', tint: '#dbe6fd', description: '' });
  });

  it('uses the stored list: new, renamed and recoloured ones; removed ones leave the editors but keep their look', () => {
    setCategories([
      { key: 'gym', label: 'Weights', color: '#dc2626', description: 'Strength work' },
      { key: 'reading', label: 'Reading', color: '#2563eb', description: 'Books' },
      { key: 'run', label: 'Running', color: '#0891b2', deleted: true }
    ]);
    expect(CATEGORIES).toEqual(['gym', 'reading']);
    expect(categoryInfo('gym')).toEqual({ label: 'Weights', color: '#dc2626', tint: tintOf('#dc2626'), description: 'Strength work' });
    expect(categoryInfo('run').label).toBe('Running');
    expect(categoryInfo('care').label).toBe('Care'); // no longer known: its key, grey
    expect(categoryInfo('care').color).toBe('#80868b');
    setCategories([]);
    expect(CATEGORIES).toHaveLength(9); // an empty list means the starting ones
  });

  it('tints a colour lightly, and makes unique keys from names', () => {
    expect(tintOf('#000000')).toBe('#d9d9d9');
    expect(tintOf('#ffffff')).toBe('#ffffff');
    expect(categoryKey('Side Projects!', [])).toBe('side-projects');
    expect(categoryKey('Gym', ['gym', 'gym-2'])).toBe('gym-3');
    expect(categoryKey('💪', [])).toBe('category');
  });
});
