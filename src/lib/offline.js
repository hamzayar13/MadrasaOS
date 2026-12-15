// Offline support (feature 15). Attendance marked without internet is kept on this
// device and uploaded when the connection returns. Student lists are cached so the
// attendance screen still opens offline.
const CACHE = 'madrasaos-cache:';
const QUEUE = 'madrasaos-offline-attendance';

export function cacheSet(key, value) {
  try {
    localStorage.setItem(CACHE + key, JSON.stringify(value));
  } catch {
    /* storage full: caching is best-effort */
  }
}
export function cacheGet(key) {
  try {
    return JSON.parse(localStorage.getItem(CACHE + key));
  } catch {
    return null;
  }
}

// fetch() failures look different in each browser; Supabase passes the text through.
export function isNetworkError(e) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(String(e?.message || e));
}

export function pendingAttendance() {
  try {
    return JSON.parse(localStorage.getItem(QUEUE)) || [];
  } catch {
    return [];
  }
}
function setPending(list) {
  localStorage.setItem(QUEUE, JSON.stringify(list));
  window.dispatchEvent(new Event('madrasaos-offline-change'));
}

// One entry per date + session; a later save for the same class time replaces the marks it covers.
export function queueAttendance(date, session, rows) {
  const list = pendingAttendance();
  const i = list.findIndex((x) => x.date === date && x.session === session);
  if (i >= 0) {
    const marks = new Map(list[i].rows.map((r) => [r.student_id, r.status]));
    for (const r of rows) marks.set(r.student_id, r.status);
    list[i].rows = [...marks].map(([student_id, status]) => ({ student_id, status }));
  } else {
    list.push({ date, session, rows, queuedAt: new Date().toISOString() });
  }
  setPending(list);
}

export function queuedRowsFor(date, session) {
  return pendingAttendance().find((x) => x.date === date && x.session === session)?.rows ?? [];
}

let flushing = false;
// Upload queued attendance, oldest first. Stops at the first network error and keeps the rest.
export async function flushAttendance(save) {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const item of pendingAttendance()) {
      try {
        await save(item.date, item.session, item.rows);
      } catch (e) {
        if (isNetworkError(e)) break;
        throw e;
      }
      setPending(pendingAttendance().filter((x) => !(x.date === item.date && x.session === item.session)));
      sent++;
    }
  } finally {
    flushing = false;
  }
  return sent;
}
