// Every string shown on screen has an Urdu translation, with the same {placeholders}.
import { describe, expect, it } from 'vitest';
import { UI_STRINGS } from '../scripts/ui-strings.mjs';
import { UR } from '../src/lib/ur.js';
import { ONE, translate } from '../src/lib/i18n.jsx';

const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('Urdu translations', () => {
  it('cover every UI string', () => {
    expect(UI_STRINGS.filter((k) => !(k in UR))).toEqual([]);
  });
  it('keep the same placeholders', () => {
    const bad = Object.entries(UR).filter(([en, ur]) => holes(en).join() !== holes(ur).join());
    expect(bad).toEqual([]);
  });
  it('singular forms exist in Urdu and keep the other placeholders', () => {
    for (const [many, one] of Object.entries(ONE)) {
      expect(UR[one], one).toBeTruthy();
      expect(holes(one).join(), one).toBe(holes(many).filter((h) => h !== 'n').join());
      expect(holes(UR[one]).join(), one).toBe(holes(one).join());
    }
    expect(translate('en', '{n} students paid', { n: 1 })).toBe('1 student paid');
    expect(translate('en', '{n} students paid', { n: 2 })).toBe('2 students paid');
    expect(translate('ur', '{n} months due, {amount} in total.', { n: 1, amount: 'Rs 500' })).toBe('1 مہینے کی فیس باقی ہے، کل Rs 500۔');
  });
  it('have no empty values', () => {
    expect(Object.entries(UR).filter(([, ur]) => !ur.trim())).toEqual([]);
  });
  it('suggested questions keep the words the demo assistant looks for', () => {
    expect(UR['Whose fees are due this month?']).toContain('فیس');
    expect(UR['Who was absent in the last 7 days?']).toContain('غیر حاضر');
    expect(UR['Which Hifz students have not recited Manzil for 7 days?']).toContain('منزل');
    expect(UR['How much is in each fund?']).toContain('فنڈ');
    expect(UR['How many students do we have?']).toContain('طلبہ');
  });
});
