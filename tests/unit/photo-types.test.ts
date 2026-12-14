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
