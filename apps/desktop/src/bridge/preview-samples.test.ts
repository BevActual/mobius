import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { parseBook, readYear } from '../apps/money/money-format';
import { parseForm, readAnswers } from '../apps/database/forms/forms-format';
import { parseDeck, readReviews } from '../apps/notes/cards/cards-format';
import { parseFace } from '../apps/design/type/type-format';
import { parseNotebook } from '../apps/code/code-notebook';
import { parsePublication } from '../apps/docs/publish/publish-format';
import { parseBoard } from '../apps/whiteboard/board-format';
import { parseHome } from '../apps/rooms/rooms-format';
import { parseComposition } from '../apps/video/motion/motion-format';
import { parsePart } from '../apps/cad/cad-format';
import { parseScene } from '../apps/3d/scene-format';
import {
  BOARD_PATH, DECK_PATH, FACE_PATH, FORM_PATH, HOME_PATH, MONEY_BOOK, MOTION_PATH, NOTEBOOK_PATH, PART_PATH, SCENE_PATH,
  SAMPLE_ENTRIES, SAMPLE_SECRETS, sampleContacts, sampleFiles, sampleMedia, samplePdfs,
} from './preview-samples';

const files = sampleFiles(new Date('2026-12-18T10:00:00Z'));
const ok = <T extends object>(got: T) => { expect('problem' in got || 'error' in got ? got : null).toBeNull(); return got; };

describe('sample content for apps that would open blank', () => {
  it('reads back in each app the way the app reads its own files', () => {
    ok(parseBook(files[`money/${MONEY_BOOK}`]!));
    const years = Object.keys(files).filter((p) => p.startsWith('money/') && p.endsWith('.csv'));
    expect(years.length).toBeGreaterThan(0);
    expect(years.flatMap((p) => readYear(files[p]!)).length).toBeGreaterThan(40);

    ok(parseForm(files[`forms/${FORM_PATH}`]!));
    expect(readAnswers(files[`forms/${FORM_PATH.replace(/\.json$/, '')} files/answers.csv`]!).rows.length).toBeGreaterThan(3);
    ok(parseDeck(files[`cards/${DECK_PATH}`]!));
    expect(readReviews(files[`cards/${DECK_PATH.replace(/\.json$/, '')} files/reviews.csv`]!).length).toBeGreaterThan(0);
    ok(parseFace(files[`type/${FACE_PATH}`]!));
    expect(parseNotebook(files[`notebooks/${NOTEBOOK_PATH}`]!)?.cells.length).toBeGreaterThan(2);
    ok(parsePublication(files['publish/Newsletters/Riverside news.json']!));
    ok(parseBoard(files[`boards/${BOARD_PATH}`]!));
    ok(parseHome(files[`rooms/${HOME_PATH}`]!));
    ok(parseComposition(files[`motion/${MOTION_PATH}`]!));
    ok(parsePart(files[`cad/${PART_PATH}`]!));
    expect(parseScene(files[`scene/${SCENE_PATH}`]!).objects.length).toBeGreaterThan(2);
  });

  it('is the same each time for the same day', () => {
    expect(sampleFiles(new Date('2026-12-18T10:00:00Z'))).toEqual(files);
  });

  it('gives people, a media library and PDFs that open', async () => {
    const people = sampleContacts();
    expect(new Set(people.map((p) => p.id)).size).toBe(people.length);
    expect(Object.keys(files).filter((p) => p.startsWith('contacts/')).length).toBe(people.length);
    expect(sampleMedia(new Date('2026-12-18T10:00:00Z')).items.length).toBeGreaterThan(5);
    for (const bytes of Object.values(await samplePdfs())) {
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBeGreaterThan(0);
    }
  });

  it('keeps only made-up passwords', () => {
    expect(SAMPLE_ENTRIES.length).toBeGreaterThan(5);
    for (const e of SAMPLE_ENTRIES) expect(e.username ?? '').toMatch(/(^$|example|^alex$|^[a-z.]+$)/);
    expect(Object.values(SAMPLE_SECRETS).every((s) => typeof s === 'string')).toBe(true);
  });
});
