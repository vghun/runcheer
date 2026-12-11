import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prepareSessionRoute } from './prepare-route';

const bytes = new Uint8Array(readFileSync(new URL('../../fixtures/hbs_suoi_da_nam_ho_la_ban.gpx', import.meta.url)));
const counter = () => {
  let n = 0;
  return () => `cp${++n}`;
};
const gpx = (body: string) => new TextEncoder().encode(`<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`);

describe('prepareSessionRoute (shared by web and phone)', () => {
  it('turns the real GPX into a session payload with ROUTE numbers and START/FINISH', async () => {
    const r = await prepareSessionRoute(bytes, { makeId: counter() });
    if (r.status !== 'READY') throw new Error('rejected');
    expect(r.stats.totalDistanceMeters).toBeCloseTo(4256, -1);
    expect(r.source).toBe('GPX');
    expect(r.payload.route.points).toHaveLength(177);
    expect(r.payload.route.elevationSource).toBe('GPX');
    expect(r.payload.checkpoints.map((c) => c.type)).toEqual(['START', 'FINISH']);
    expect(r.payload.checkpoints.every((c) => c.dataSource === 'ROUTE')).toBe(true);
    expect(r.notes.join(' ')).toContain('không có checkpoint');
  });

  it('a bad file is refused with the specific message', async () => {
    const r = await prepareSessionRoute(gpx('<trk><trkseg><trkpt lat="91" lon="105"/><trkpt lat="21" lon="105"/></trkseg></trk>'), { makeId: counter() });
    expect(r).toMatchObject({ status: 'REJECTED' });
    if (r.status === 'REJECTED') expect(r.errors[0]?.message).toContain('Điểm thứ 1');
  });

  it('a GPX without elevation is sent as "no elevation data": nothing invented', async () => {
    const r = await prepareSessionRoute(gpx('<trk><trkseg><trkpt lat="21" lon="105"/><trkpt lat="21.001" lon="105"/><trkpt lat="21.002" lon="105"/></trkseg></trk>'), { makeId: counter() });
    if (r.status !== 'READY') throw new Error('rejected');
    expect(r.payload.route.elevationSource).toBe('NONE');
    expect(r.payload.route.points.every((p) => p.ele === undefined)).toBe(true);
    expect(r.stats.elevation.status).toBe('UNAVAILABLE');
  });

  it('imports the file\'s own waypoints as checkpoints', async () => {
    const r = await prepareSessionRoute(
      gpx('<wpt lat="21.001" lon="105"><name>Nước 1</name><type>water</type></wpt><trk><trkseg><trkpt lat="21" lon="105"/><trkpt lat="21.001" lon="105"/><trkpt lat="21.002" lon="105"/></trkseg></trk>'),
      { makeId: counter() },
    );
    if (r.status !== 'READY') throw new Error('rejected');
    expect(r.checkpoints.some((c) => c.name === 'Nước 1')).toBe(true);
    expect(r.notes.join(' ')).toContain('Đã nhập');
  });
});
