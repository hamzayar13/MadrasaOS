// One API for the whole app. With Supabase keys in .env it talks to Supabase;
// without them it runs the demo backend on sample data in the browser.
import { demoApi } from './demoApi';
import { supabase, supabaseApi } from './supabaseApi';
import { isNetworkError, queueAttendance, queuedRowsFor } from './offline';

const base = supabase ? supabaseApi : demoApi;
export const isDemo = base.mode === 'demo';

// With Supabase, attendance keeps working offline: saves are queued on this device
// (see offline.js) and the screen shows queued marks until they are uploaded.
export const api = isDemo
  ? base
  : {
      ...base,
      async saveAttendance(date, session, rows) {
        try {
          await base.saveAttendance(date, session, rows);
          return { queued: false };
        } catch (e) {
          if (!isNetworkError(e)) throw e;
          queueAttendance(date, session, rows);
          return { queued: true };
        }
      },
      async getAttendance(date, session) {
        let saved = [];
        try {
          saved = await base.getAttendance(date, session);
        } catch (e) {
          if (!isNetworkError(e)) throw e;
        }
        const queued = queuedRowsFor(date, session);
        if (!queued.length) return saved;
        const byId = new Map(saved.map((r) => [r.student_id, r]));
        for (const q of queued) byId.set(q.student_id, { ...byId.get(q.student_id), student_id: q.student_id, date, session, status: q.status, queued: true });
        return [...byId.values()];
      },
    };

// Upload function for queued attendance (always the real one, never the queuing wrapper).
export const uploadAttendance = (date, session, rows) => base.saveAttendance(date, session, rows);
