(() => {
  const listeners = []; let session = JSON.parse(localStorage.getItem('fakeSession') || 'null');
  const db = req => window.__db(req);
  class Q {
    constructor(t) { this.t = t; this.f = []; this.op = 'select'; }
    select() { if (this.op !== 'upsert' && this.op !== 'delete') this.op = 'select'; return this; }
    order(c, o) { this.ord = [c, o && o.ascending === false ? -1 : 1]; return this; }
    limit(n) { this.lim = n; return this; }
    range(a, b) { this.lim = b - a + 1; this.off = a; return this; }
    gt(c, v) { this.f.push(['gt', c, v]); return this; }
    lt(c, v) { this.f.push(['lt', c, v]); return this; }
    eq(c, v) { this.f.push(['eq', c, v]); return this; }
    in(c, v) { this.f.push(['in', c, v]); return this; }
    not(c, op, v) { this.f.push(['notnull', c]); return this; }
    maybeSingle() { this.one = true; return this; }
    single() { this.one = true; return this; }
    upsert(rows) { this.op = 'upsert'; this.rows = Array.isArray(rows) ? rows : [rows]; return this; }
    insert(rows) { this.op = 'upsert'; this.rows = Array.isArray(rows) ? rows : [rows]; return this; }
    delete() { this.op = 'delete'; return this; }
    then(res, rej) {
      // paid features: the test user has AI labeling unless a test sets window.__aiLabels = false,
      // and AdStrat unless a test sets window.__adstrat = false
      if (this.t === 'entitlements') return Promise.resolve({ data: { ai_labels: window.__aiLabels !== false, paid_until: null, adstrat: window.__adstrat !== false }, error: null }).then(res, rej);
      return db({ op: this.op, table: this.t, f: this.f, ord: this.ord, lim: this.lim, rows: this.rows, user: session && session.user.id })
        .then(r => r.error ? { data: null, error: r.error } : ({ data: this.one ? (r.data[0] || null) : r.data, error: null })).then(res, rej);
    }
  }
  const fire = (e, s) => listeners.forEach(f => f(e, s));
  const auth = {
    signInWithPassword: async ({ email }) => { session = { user: { id: 'u-' + email, email } }; localStorage.setItem('fakeSession', JSON.stringify(session)); fire('SIGNED_IN', session); return { data: { session }, error: null }; },
    signUp: async () => ({ data: {}, error: null }),
    signOut: async () => { session = null; localStorage.removeItem('fakeSession'); fire('SIGNED_OUT', null); return { error: null }; },
    resetPasswordForEmail: async (email, o) => { window.__reset = { email, o }; return { error: null }; },
    updateUser: async u => { window.__newPass = u.password; return { data: {}, error: null }; },
    onAuthStateChange: f => { listeners.push(f); setTimeout(() => f('INITIAL_SESSION', session), 0); return { data: { subscription: { unsubscribe() { } } } }; }
  };
  window.__fireRecovery = () => fire('PASSWORD_RECOVERY', session);
  window.__channels = [];
  window.supabase = { createClient: () => ({ auth, from: t => new Q(t),
    channel: () => { const ch = { cbs: [], on(_, __, cb) { this.cbs.push(cb); return this; }, subscribe() { window.__channels.push(this); return this; } }; return ch; },
    removeChannel: () => { } }) };
})();
