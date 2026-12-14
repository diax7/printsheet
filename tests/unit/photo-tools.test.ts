import { describe, expect, it } from 'vitest';
import { stepLabel } from '@/photo/ui/history';
import { PHOTO_TOOLS } from '@/photo/ui/screen';

describe('the Photo Editor tools', () => {
  it('each opens with its own key', () => {
    const keys = PHOTO_TOOLS.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('History names brush strokes and tapped areas', () => {
    expect(stepLabel({ id: 'a', tool: 'brush', mode: 'erase', radius: 3, points: [1, 1] })).toBe(
      'Erase',
    );
    expect(stepLabel({ id: 'b', tool: 'brush', mode: 'restore', radius: 3, points: [1, 1] })).toBe(
      'Restore',
    );
    expect(
      stepLabel({ id: 'c', tool: 'area', x: 1, y: 1, colour: '#ffffff', tolerance: 5, reach: 1 }),
    ).toBe('Erase area');
    expect(stepLabel({ id: 'd', tool: 'specks', maxAlpha: 40, maxArea: 200 })).toBe(
      'Remove faint specks',
    );
  });

  it('Fix for print is first, on key F', () => {
    expect(PHOTO_TOOLS[0]).toMatchObject({ id: 'fix', key: 'f', label: 'Fix for print' });
  });
});
