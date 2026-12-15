import { can } from './utils';

// The menu, in groups. `need` is the permission a page needs (null = every staff role).
export const NAV_GROUPS = [
  {
    label: null,
    items: [{ to: '/', label: 'Today', icon: 'home', need: null }],
  },
  {
    label: 'Daily',
    items: [
      {
        to: '/attendance',
        label: 'Attendance',
        icon: 'check',
        need: 'attendance',
      },
      { to: '/hifz', label: 'Hifz', icon: 'book', need: 'hifz' },
      {
        to: '/announcements',
        label: 'Announcements',
        icon: 'megaphone',
        need: null,
      },
    ],
  },
  {
    label: 'Money',
    items: [
      { to: '/fees', label: 'Fees', icon: 'wallet', need: 'fees' },
      { to: '/funds', label: 'Funds', icon: 'fund', need: 'funds' },
      { to: '/reports', label: 'Reports', icon: 'chart', need: 'reports' },
    ],
  },
  {
    label: 'Madrasa',
    items: [
      { to: '/students', label: 'Students', icon: 'users', need: null },
      {
        to: '/import',
        label: 'Import register',
        icon: 'camera',
        need: 'importRegister',
      },
      { to: '/staff', label: 'Staff', icon: 'shield', need: 'staff' },
      { to: '/ask', label: 'Ask', icon: 'chat', need: null },
      { to: '/planned', label: 'Not built yet', icon: 'list', need: null },
    ],
  },
];

export const NAV = NAV_GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label })));

const allowed = (role) => (n) => !n.need || can(role, n.need);

// Desktop menu: the groups this role can see.
export const groupsFor = (role) =>
  NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter(allowed(role)),
  })).filter((g) => g.items.length);

// Phones: the most used pages first. The first four go in the bottom bar, the rest under "More".
const MOBILE_ORDER = ['/', '/attendance', '/fees', '/students', '/hifz', '/funds', '/announcements', '/reports', '/ask', '/import', '/staff', '/planned'];
export const navFor = (role) => MOBILE_ORDER.map((to) => NAV.find((n) => n.to === to)).filter(allowed(role));
export const MOBILE_MAIN = 4;

// The menu group a page belongs to, for the small label above its title.
export const groupOf = (path) => NAV.find((n) => n.to !== '/' && (path === n.to || path.startsWith(n.to + '/')))?.group ?? null;
