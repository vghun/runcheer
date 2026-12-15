import { describe, expect, it } from 'vitest';
import { draftOf, emptyDraft, kindBody, kindLabel, matchesFilter } from './race-kind';

describe('race kind (Giải chạy / Buổi tập)', () => {
  it('labels a race with distance and bib, a training run, and nothing for an unclassified race', () => {
    expect(kindLabel({ kind: 'EVENT', eventDistance: 'HALF', bib: '1234' })).toBe('Giải chạy · 21K · BIB 1234');
    expect(kindLabel({ kind: 'EVENT', eventDistance: 'OTHER', eventMeters: 15_500 })).toBe('Giải chạy · 15,5 km');
    expect(kindLabel({ kind: 'TRAINING' })).toBe('Tập');
    expect(kindLabel({})).toBeUndefined();
  });

  it('builds the body the API takes, or says what is missing', () => {
    expect(kindBody(emptyDraft())).toMatchObject({ ok: false });
    expect(kindBody({ ...emptyDraft(), kind: 'TRAINING', bib: 'x' })).toEqual({ ok: true, body: { kind: 'TRAINING' } });
    expect(kindBody({ ...emptyDraft(), kind: 'EVENT' })).toEqual({ ok: false, message: 'Chọn cự ly đăng ký của giải.' });
    expect(kindBody({ kind: 'EVENT', eventDistance: '10K', otherKm: '', bib: ' A-7 ' })).toEqual({ ok: true, body: { kind: 'EVENT', eventDistance: '10K', bib: 'A-7' } });
    expect(kindBody({ kind: 'EVENT', eventDistance: 'OTHER', otherKm: '15,5', bib: '' })).toEqual({ ok: true, body: { kind: 'EVENT', eventDistance: 'OTHER', eventMeters: 15_500 } });
    for (const otherKm of ['', '0', 'abc', '301']) expect(kindBody({ kind: 'EVENT', eventDistance: 'OTHER', otherKm, bib: '' })).toMatchObject({ ok: false });
    expect(kindBody({ kind: 'EVENT', eventDistance: '5K', otherKm: '', bib: 'x'.repeat(21) })).toMatchObject({ ok: false });
  });

  it('round-trips a saved race through the form', () => {
    const info = { kind: 'EVENT' as const, eventDistance: 'OTHER' as const, eventMeters: 12_300, bib: '9' };
    expect(kindBody(draftOf(info))).toEqual({ ok: true, body: info });
  });

  it('filters the history like the web', () => {
    expect(matchesFilter('EVENT', { kind: 'EVENT' })).toBe(true);
    expect(matchesFilter('EVENT', { kind: 'TRAINING' })).toBe(false);
    expect(matchesFilter('TRAINING', undefined)).toBe(true);
    expect(matchesFilter('TRAINING', {})).toBe(true);
    expect(matchesFilter('ALL', { kind: 'EVENT' })).toBe(true);
  });
});
