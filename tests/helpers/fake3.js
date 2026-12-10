(() => {
  const listeners = []; let session = JSON.parse(localStorage.getItem('fakeSession') || 'null');
  class Q {
    constructor(t) { this.t = t; this.f = []; this.op = 'select'; }
    select() { this.wantRows = true; return this; }
    order() { return this; } limit() { return this; } range() { return this; }
    eq(c, v) { this.f.push(['eq', c, v]); return this; } gt() { return this; } lt() { return this; } in() { return this; } not() { return this; } is() { return this; }
    maybeSingle() { this.one = true; return this; } single() { this.one = true; return this; }
    upsert(r) { this.op = 'upsert'; this.rows = [].concat(r); return this; }
    insert(r) { this.op = 'insert'; this.rows = [].concat(r); return this; }
    update(p) { this.op = 'update'; this.patch = p; return this; }
    delete() { this.op = 'delete'; return this; }
    then(res, rej) {
      // paid features: the test user has AI labeling unless a test sets window.__aiLabels = false,
      // and AdStrat unless a test sets window.__adstrat = false
      if (this.t === 'entitlements') return Promise.resolve({ data: { ai_labels: window.__aiLabels !== false, paid_until: null, adstrat: window.__adstrat !== false }, error: null }).then(res, rej); return window.__db({ op: this.op, table: this.t, f: this.f, rows: this.rows, patch: this.patch, user: session && session.user.id })
      .then(r => ({ data: this.one ? (r.data[0] || null) : r.data, error: r.error || null })).then(res, rej); }
  }
  const auth = { onAuthStateChange: f => { listeners.push(f); setTimeout(() => f('INITIAL_SESSION', session), 0); return { data: { subscription: { unsubscribe() { } } } }; },
    signOut: async () => ({}), signInWithPassword: async () => ({}) };
  window.__channels = [];
  window.supabase = { createClient: () => ({ auth, from: t => new Q(t), channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() { } }) };
})();
