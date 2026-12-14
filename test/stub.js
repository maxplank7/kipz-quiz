// in-memory Firestore/Auth stub voor smoke test
const store = {}; const subs = [];
const path = p => p.join('/');
export const app = {}; export const auth = {}; export const db = {};
export const ADMINS = ['maxim.verplanken@gmail.com'];
export const login = async () => {}; export const logout = async () => {};
export const onAuthStateChanged = (a, cb) => setTimeout(() => cb({ email: 'maxim.verplanken@gmail.com', displayName: 'Maxim Test' }), 10);
export const doc = (...p) => { if (p[0] && p[0].__col) return { __doc: [...p[0].p, ...p.slice(1)] }; return { __doc: p.slice(1) }; };
export const collection = (...p) => ({ __col: true, p: p.slice(1) });
const docsOf = c => Object.entries(store).filter(([k]) => { const s = k.split('/'); return s.length === c.p.length + 1 && k.startsWith(path(c.p) + '/'); })
  .map(([k, v]) => ({ id: k.split('/').pop(), data: () => v, exists: () => true }));
export const getDocs = async c => ({ docs: docsOf(c) });
export const getDoc = async d => ({ exists: () => !!store[path(d.__doc)], data: () => store[path(d.__doc)] });
const notify = () => subs.forEach(([c, cb]) => cb({ docs: docsOf(c) }));
export const setDoc = async (d, v, o) => { const k = path(d.__doc); store[k] = o?.merge ? { ...store[k], ...v } : v; notify(); };
export const deleteDoc = async d => { delete store[path(d.__doc)]; notify(); };
export const writeBatch = () => { const ops = []; return { set: (d, v, o) => ops.push([d, v, o]), commit: async () => { ops.forEach(([d, v, o]) => { const k=path(d.__doc); store[k] = o?.merge ? { ...store[k], ...v } : v; }); notify(); } }; };
export const onSnapshot = (c, cb) => { const s=[c, cb]; subs.push(s); cb({ docs: docsOf(c) }); return () => subs.splice(subs.indexOf(s),1); };
export const serverTimestamp = () => 'ts';
export const deleteField = () => '__DEL__';
export const updateDoc = async (d, v) => { const k = path(d.__doc); const o = store[k] = structuredClone(store[k] || {});
  for (const [p, val] of Object.entries(v)) { const ks = p.split('.'); let t = o; ks.slice(0, -1).forEach(x => t = (t[x] ||= {})); if (val === '__DEL__') delete t[ks.at(-1)]; else t[ks.at(-1)] = val; }
  notify(); };
