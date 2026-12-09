import { describe, expect, it } from 'vitest';
import { detectStatementTableGeometry, findStatementCell, type PixelImage } from './statementTableGeometry';

/** A white canvas on which dark table rules can be drawn, like a rendered Shinhan PDF page. */
function canvas(width: number, height: number) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const dark = (x: number, y: number, tone = 20) => { const offset = (y * width + x) * 4; data[offset] = tone; data[offset + 1] = tone; data[offset + 2] = tone; };
  return {
    image: { width, height, data } as PixelImage,
    hline: (y: number, from: number, to: number, tone?: number) => { for (let x = from; x <= to; x += 1) dark(x, y, tone); },
    vline: (x: number, from: number, to: number, tone?: number) => { for (let y = from; y <= to; y += 1) dark(x, y, tone); },
  };
}

/** Rows at PDF y 180 and 140 on a 300px page at scale 1 sit at canvas y 120 and 160. */
function table() {
  const page = canvas(620, 300);
  for (const y of [100, 140, 180]) page.hline(y, 30, 540);
  page.vline(30, 100, 180);
  page.vline(540, 100, 180);
  return page;
}

describe('statement table geometry', () => {
  it('finds the outer borders and every horizontal rule around the rows', () => {
    expect(detectStatementTableGeometry(table().image, 1, [180, 140])).toEqual({ left: 30, right: 540, horizontalLines: [100, 140, 180] });
  });

  it('treats an anti-aliased two-pixel rule as one line', () => {
    const page = table();
    page.hline(141, 30, 540);
    expect(detectStatementTableGeometry(page.image, 1, [180, 140])?.horizontalLines).toEqual([100, 140, 180]);
  });

  it('ignores short rules that do not span the table', () => {
    const page = table();
    page.hline(120, 30, 200);
    expect(detectStatementTableGeometry(page.image, 1, [180, 140])?.horizontalLines).toEqual([100, 140, 180]);
  });

  it('only looks near the rows on the page', () => {
    const page = table();
    page.hline(280, 30, 540);
    expect(detectStatementTableGeometry(page.image, 1, [180, 140])?.horizontalLines).toEqual([100, 140, 180]);
  });

  it('gives up without rows or without at least two rules', () => {
    expect(detectStatementTableGeometry(table().image, 1, [])).toBeUndefined();
    const page = canvas(620, 300);
    page.hline(140, 30, 540);
    expect(detectStatementTableGeometry(page.image, 1, [180, 140])).toBeUndefined();
  });

  it('reads grey rules and ends a table without side borders where its rules end', () => {
    const page = canvas(620, 300);
    for (const y of [100, 140, 180]) page.hline(y, 36, 559, 170);
    for (const x of [40, 41, 42, 44, 46]) { page.vline(x, 112, 128); page.vline(x, 152, 168); } // a date column near the left edge
    expect(detectStatementTableGeometry(page.image, 1, [180, 140])).toEqual({ left: 36, right: 559, horizontalLines: [100, 140, 180] });
  });

  it('scales the search window with the render scale', () => {
    const page = canvas(1240, 600);
    for (const y of [200, 280, 360]) page.hline(y, 60, 1080);
    page.vline(60, 200, 360);
    page.vline(1080, 200, 360);
    expect(detectStatementTableGeometry(page.image, 2, [180, 140])).toEqual({ left: 60, right: 1080, horizontalLines: [200, 280, 360] });
  });
});

describe('statement cell lookup', () => {
  /** Three columns between x 30-200-400-540, rows between y 100-140-180; digit strokes in the middle cell. */
  function grid() {
    const page = table();
    page.vline(200, 100, 180);
    page.vline(400, 100, 180);
    for (const x of [240, 260, 280, 300]) page.vline(x, 112, 128); // the hidden number's own strokes
    return page;
  }

  it('returns the inside of the cell that holds the point, ignoring the text strokes in it', () => {
    expect(findStatementCell(grid().image, 270, 120, [100, 140, 180])).toEqual({ x: 201, y: 101, width: 199, height: 39 });
  });

  it('gives up when there is no rule below the point', () => {
    expect(findStatementCell(grid().image, 270, 190, [100, 140, 180])).toBeUndefined();
  });
});
