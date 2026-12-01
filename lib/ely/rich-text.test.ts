import { describe, expect, it } from 'vitest';
import { elyPlainText, parseElyInline, parseElyText } from './rich-text';

describe('ELY reply typography', () => {
  it('turns **bold** and _italic_ into styled text without the marks', () => {
    expect(parseElyInline('You have **3 overdue tasks** and _one_ meeting.')).toEqual([
      { kind: 'text', text: 'You have ' },
      { kind: 'bold', text: '3 overdue tasks' },
      { kind: 'text', text: ' and ' },
      { kind: 'italic', text: 'one' },
      { kind: 'text', text: ' meeting.' },
    ]);
  });

  it('leaves snake_case, file names and arithmetic alone', () => {
    const parts = parseElyInline('Check lead_status in report_2026.csv, 5 * 3 = 15');
    expect(parts).toEqual([{ kind: 'text', text: 'Check lead_status in report_2026.csv, 5 * 3 = 15' }]);
  });

  it('makes lists, numbered steps and headings from Markdown lines', () => {
    const blocks = parseElyText('## Today\nHere is your plan:\n- Visit **Shoprite**\n* Call Ada\n\n1. First\n2. Second\n---');
    expect(blocks.map((b) => b.type)).toEqual(['heading', 'paragraph', 'bullets', 'numbered']);
    expect(blocks[2]).toEqual({
      type: 'bullets',
      items: [
        [{ kind: 'text', text: 'Visit ' }, { kind: 'bold', text: 'Shoprite' }],
        [{ kind: 'text', text: 'Call Ada' }],
      ],
    });
  });

  it('replaces dash separators and drops stray marks', () => {
    expect(elyPlainText('Your day looks clear — no urgent tasks. **Great')).toBe('Your day looks clear, no urgent tasks. Great');
    // Hyphens inside words and real place names stay.
    expect(elyPlainText('Follow-up on Lekki - Epe Expressway')).toBe('Follow-up on Lekki - Epe Expressway');
  });

  it('copies as clean text with bullets', () => {
    expect(elyPlainText('**Top leads**\n- Ada\n- Bayo')).toBe('Top leads\n\n• Ada\n• Bayo');
  });

  it('keeps underline spans and link labels', () => {
    expect(parseElyInline('See <u>Kano Depot</u> on [the map](https://x.test)')).toEqual([
      { kind: 'text', text: 'See ' },
      { kind: 'underline', text: 'Kano Depot' },
      { kind: 'text', text: ' on the map' },
    ]);
  });
});
