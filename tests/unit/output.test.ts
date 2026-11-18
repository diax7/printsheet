import { describe, expect, it } from 'vitest';
import { outputKind, partFileName } from '@/export/output';

describe('outputKind', () => {
  it('is a single file when there is one part, whatever was chosen', () => {
    expect(outputKind({ format: 'pdf', splitOutput: 'files' }, 1)).toBe('single');
    expect(outputKind({ format: 'png', splitOutput: 'zip' }, 1)).toBe('single');
  });

  it('follows the choice for several parts', () => {
    expect(outputKind({ format: 'pdf', splitOutput: 'zip' }, 3)).toBe('zip');
    expect(outputKind({ format: 'pdf', splitOutput: 'pdf-pages' }, 3)).toBe('pdf-pages');
    expect(outputKind({ format: 'pdf', splitOutput: 'files' }, 3)).toBe('files');
    expect(outputKind({ format: 'png', splitOutput: 'files' }, 3)).toBe('files');
  });

  it('makes a zip of PNGs when one PDF with pages was chosen (a PNG has no pages)', () => {
    expect(outputKind({ format: 'png', splitOutput: 'pdf-pages' }, 2)).toBe('zip');
  });
});

describe('partFileName', () => {
  it('numbers the sheets of a split job, and leaves a single file as it is', () => {
    expect(partFileName('job', { number: 2, of: 3 }, 'pdf')).toBe('job-sheet-2-of-3.pdf');
    expect(partFileName('job', { number: 1, of: 1 }, 'png')).toBe('job.png');
  });
});
