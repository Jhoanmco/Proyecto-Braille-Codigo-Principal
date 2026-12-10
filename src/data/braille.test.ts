import { describe, expect, it } from 'vitest';
import {
  dotsToUnicode,
  encodeTextToBrailleCells,
  encodeTextToBrailleUnicode,
  unicodeToDots,
} from './braille';

describe('Braille encoding', () => {
  it('encodes capital letters and consecutive numbers with their indicators', () => {
    const cells = encodeTextToBrailleCells('A12');

    expect(cells.map(({ sourceChar }) => sourceChar)).toEqual([
      '↑',
      'A',
      '#',
      '1',
      '2',
    ]);
    expect(cells.map(({ dots }) => dots)).toEqual([
      [6],
      [1],
      [3, 4, 5, 6],
      [1],
      [1, 2],
    ]);
  });

  it('starts a new numeric sequence after a space', () => {
    expect(encodeTextToBrailleCells('12 3').map(({ sourceChar }) => sourceChar))
      .toEqual(['#', '1', '2', ' ', '#', '3']);
  });

  it('converts valid Braille cells to and from dot numbers', () => {
    const cell = dotsToUnicode([1, 3, 8]);

    expect(unicodeToDots(cell)).toEqual([1, 3, 8]);
    expect(unicodeToDots('A')).toEqual([]);
    expect(encodeTextToBrailleUnicode('A')).toBe(`${dotsToUnicode([6])}${dotsToUnicode([1])}`);
  });
});
