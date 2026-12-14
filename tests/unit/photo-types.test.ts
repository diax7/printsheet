import { describe, expect, it } from 'vitest';
import { InvalidSheetError, parseImageEdit, readImageEdit, type EditRoots } from '@/model/validate';
import { MAX_EDIT_STEPS, type EditStep } from '@/photo/types';

/** A 400 × 300 px root, an edited image made from it, and a vector design. */
const roots: EditRoots = new Map([
  ['root', { widthPx: 400, heightPx: 300, edited: false, vector: false }],
  ['edited', { widthPx: 200, heightPx: 300, edited: true, vector: false }],
  ['logo-svg', { widthPx: 1000, heightPx: 1000, edited: false, vector: true }],
]);

const steps: EditStep[] = [
  { id: 's1', tool: 'crop', rect: { x: 10, y: 0, w: 200, h: 300 } },
  { id: 's2', tool: 'turn', quarter: 1, flipX: true, flipY: false },
  { id: 's3', tool: 'adjust', brightness: -20, contrast: 100, saturation: -100 },
];

/** The whole result of `steps`: the crop is 200 × 300, turned a quarter. */
const trim = { x: 0, y: 0, w: 300, h: 200 };

const parse = (raw: unknown): unknown => parseImageEdit(raw, 'self', roots);

describe('the photo edit recipe', () => {
  it('validate keeps an edit and refuses a broken one', () => {
    expect(parse({ originalId: 'root', steps, trim })).toEqual({ originalId: 'root', steps, trim });
    const broken: Array<[unknown, RegExp]> = [
      [{ id: 'x', tool: 'blur' }, /step 1 .*tool/],
      [{ id: 'x', tool: 'crop', rect: { x: 300, y: 0, w: 101, h: 10 } }, /step 1 \(crop\)/],
      [{ id: 'x', tool: 'crop', rect: { x: 0, y: 0, w: 0, h: 10 } }, /step 1 \(crop\)/],
      [
        { id: 'x', tool: 'adjust', brightness: 101, contrast: 0, saturation: 0 },
        /step 1 \(adjust\)/,
      ],
      [{ id: 'x', tool: 'turn', quarter: 4, flipX: false, flipY: false }, /step 1 \(turn\)/],
      [{ id: '', tool: 'turn', quarter: 0, flipX: false, flipY: false }, /step 1 .*id/],
    ];
    for (const [step, message] of broken) {
      expect(() => parse({ originalId: 'root', steps: [step], trim })).toThrow(message);
    }
    const tooMany = Array.from({ length: MAX_EDIT_STEPS + 1 }, (_, i) => ({
      ...steps[2],
      id: `a${i}`,
    }));
    expect(() => parse({ originalId: 'root', steps: tooMany, trim })).toThrow(/at most 500 steps/);
    const twice = [steps[0], { ...steps[1], id: 's1' }];
    expect(() => parse({ originalId: 'root', steps: twice, trim })).toThrow(/step 2 .*id/);
  });

  it('brush and area steps keep their values and refuse broken ones', () => {
    const strokes: EditStep[] = [
      { id: 'b1', tool: 'brush', mode: 'erase', radius: 12, points: [-5, 0, 400, 300, 405, 310] },
      { id: 'b2', tool: 'brush', mode: 'restore', radius: 0.7, points: [10, 10] },
      { id: 'b3', tool: 'area', x: 20.5, y: 3, colour: '#fafafa', tolerance: 10, reach: 4 },
    ];
    const kept = { originalId: 'root', steps: strokes, trim: { x: 0, y: 0, w: 400, h: 300 } };
    expect(parse(kept)).toEqual(kept);
    const brush = strokes[0] as Extract<EditStep, { tool: 'brush' }>;
    const area = strokes[2] as Extract<EditStep, { tool: 'area' }>;
    const broken: unknown[] = [
      { ...brush, mode: 'paint' },
      { ...brush, radius: 0.5 },
      { ...brush, radius: 2001 },
      { ...brush, points: [] },
      { ...brush, points: [1, 2, 3] },
      { ...brush, points: [1.5, 2] },
      { ...brush, points: [-13, 0] },
      { ...brush, points: [0, 313] },
      { ...brush, points: Array.from({ length: 8002 }, () => 1) },
      { ...area, colour: 'white' },
      { ...area, x: 401 },
      { ...area, tolerance: 101 },
      { ...area, reach: 0 },
      { ...area, reach: 65 },
    ];
    for (const step of broken) {
      expect(() =>
        parse({ originalId: 'root', steps: [step], trim: { x: 0, y: 0, w: 400, h: 300 } }),
      ).toThrow(/step 1/);
    }
  });

  it('specks steps keep their values and refuse broken ones', () => {
    const specks: EditStep = { id: 'k1', tool: 'specks', maxAlpha: 40, maxArea: 278 };
    const kept = { originalId: 'root', steps: [specks], trim: { x: 0, y: 0, w: 400, h: 300 } };
    expect(parse(kept)).toEqual(kept);
    const broken: unknown[] = [
      { ...specks, maxAlpha: 0 },
      { ...specks, maxAlpha: 255 },
      { ...specks, maxAlpha: 40.5 },
      { ...specks, maxArea: 0 },
      { ...specks, maxArea: 100_001 },
      { ...specks, maxArea: undefined },
    ];
    for (const step of broken) {
      expect(() =>
        parse({ originalId: 'root', steps: [step], trim: { x: 0, y: 0, w: 400, h: 300 } }),
      ).toThrow(/step 1/);
    }
  });

  it('the trim box must lie inside the result of the steps', () => {
    const at = (box: unknown): unknown => parse({ originalId: 'root', steps, trim: box });
    expect(at({ x: 299, y: 199, w: 1, h: 1 })).toMatchObject({ trim: { x: 299, y: 199 } });
    expect(() => at({ x: 0, y: 0, w: 301, h: 200 })).toThrow(/trim width/);
    expect(() => at({ x: 0, y: 1, w: 300, h: 200 })).toThrow(/trim height/);
    expect(() => at({ x: 300, y: 0, w: 1, h: 1 })).toThrow(/trim left/);
    expect(() => at(undefined)).toThrow(/trim left/);
    const empty = [steps[0], { id: 'c2', tool: 'crop', rect: { x: 300, y: 0, w: 50, h: 50 } }];
    expect(() => parse({ originalId: 'root', steps: empty, trim })).toThrow(/leave nothing/);
  });

  it('crop and trim values are whole pixels, and a vector is never the original', () => {
    const half = [{ id: 'h', tool: 'crop', rect: { x: 0.5, y: 0, w: 100, h: 100 } }];
    expect(() => parse({ originalId: 'root', steps: half, trim })).toThrow(/whole number/);
    const at = { originalId: 'root', steps, trim: { ...trim, w: 299.5 } };
    expect(() => parse(at)).toThrow(/whole number/);
    expect(() => parse({ originalId: 'logo-svg', steps: [], trim })).toThrow(/not a vector/);
  });

  it('originalId must exist, must not be itself, must not be an edited image', () => {
    expect(() => parse({ originalId: 'gone', steps, trim })).toThrow(InvalidSheetError);
    expect(() => parse({ originalId: 'self', steps, trim })).toThrow(/itself/);
    expect(() => parse({ originalId: 'edited', steps, trim })).toThrow(/edited image/);
  });

  it('fromVector must exist and be a vector image', () => {
    const edit = {
      originalId: 'root',
      steps: [],
      trim: { x: 1, y: 2, w: 3, h: 4 },
      fromVector: 'logo-svg',
    };
    expect(parse(edit)).toEqual(edit);
    expect(() => parse({ ...edit, fromVector: 'root' })).toThrow(/vector/);
    expect(() => parse({ ...edit, fromVector: 'gone' })).toThrow(/vector/);
  });

  it('a missing original drops edit and keeps the image', () => {
    expect(readImageEdit(undefined, 'self', roots)).toEqual({ dropped: false });
    expect(readImageEdit({ originalId: 'root', steps, trim }, 'self', roots)).toEqual({
      edit: { originalId: 'root', steps, trim },
      dropped: false,
    });
    expect(readImageEdit({ originalId: 'gone', steps, trim }, 'self', roots)).toEqual({
      dropped: true,
    });
    expect(readImageEdit({ originalId: 'root', steps: 'x', trim }, 'self', roots)).toEqual({
      dropped: true,
    });
  });
});

describe('brush stroke budget', () => {
  it('refuses an edit whose strokes would take too long to replay', () => {
    const huge = [0, 1, 2].map((i) => ({
      id: `h${i}`,
      tool: 'brush',
      mode: 'erase',
      radius: 2000,
      points: Array.from({ length: 4000 }, (_, k) => (k % 2 ? 0 : k % 4 ? 0 : 400)),
    }));
    expect(() =>
      parse({ originalId: 'root', steps: huge, trim: { x: 0, y: 0, w: 400, h: 300 } }),
    ).toThrow(/more brush strokes than can be replayed/);
    const fine = [{ id: 'f', tool: 'brush', mode: 'erase', radius: 20, points: [0, 0, 400, 300] }];
    expect(
      parse({ originalId: 'root', steps: fine, trim: { x: 0, y: 0, w: 400, h: 300 } }),
    ).toBeTruthy();
  });
});
