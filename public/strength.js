/* Password strength — one implementation shared by the browser (live meter) and the server (enforced rule). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.PwStrength = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const LABELS = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'];
  const COMMON = new Set(('password,password1,password12,password123,password1234,passw0rd,p@ssw0rd,p@ssword,qwerty,qwerty123,qwertyuiop,asdfghjkl,zxcvbnm,' +
    '12345678,123456789,1234567890,11111111,00000000,87654321,iloveyou,welcome,welcome1,welcome123,admin,admin123,administrator,letmein,monkey,dragon,' +
    'football,baseball,abc12345,abcd1234,abc123456,sunshine,princess,superman,trustno1,changeme,master,login,starwars,whatever,freedom,shadow,michael,' +
    'charlie,donald,qazwsx,1q2w3e4r,1qaz2wsx,000000,654321,666666,121212,123123,123321,iloveyou1,hello123,secret,test1234,default,guest,india123,india@123').split(','));
  const SEQ = ['abcdefghijklmnopqrstuvwxyz', '0123456789', 'qwertyuiopasdfghjklzxcvbnm'];
  const hasSeq = (s) => { s = s.toLowerCase(); return SEQ.some((q) => { for (let i = 0; i + 4 <= q.length; i++) { const w = q.slice(i, i + 4); if (s.includes(w) || s.includes([...w].reverse().join(''))) return true; } return false; }); };

  function evaluate(pw, ctx) {
    pw = String(pw || ''); ctx = ctx || {};
    const len = pw.length, lower = /[a-z]/.test(pw), upper = /[A-Z]/.test(pw), digit = /\d/.test(pw), symbol = /[^A-Za-z0-9]/.test(pw);
    const classes = lower + upper + digit + symbol;
    const checks = { length: len >= 8, long: len >= 12, mixed: lower && upper, number: digit, symbol };
    if (!len) return { score: 0, label: '', ok: false, tips: [], checks, empty: true };
    const bare = pw.toLowerCase().replace(/[^a-z0-9]/g, '');
    const personal = [ctx.name, ctx.email && String(ctx.email).split('@')[0]].filter(Boolean)
      .flatMap((v) => String(v).toLowerCase().split(/[^a-z0-9]+/)).filter((t) => t.length >= 4);
    const tips = [];
    if (len < 8) return { score: 0, label: LABELS[0], ok: false, tips: ['Use at least 8 characters'], checks };
    if (COMMON.has(pw.toLowerCase()) || COMMON.has(bare)) return { score: 0, label: LABELS[0], ok: false, tips: ['This is a very common password — pick something less guessable'], checks };
    let pts = (len >= 8) + (len >= 12) + (len >= 16) + (classes >= 3) + (classes >= 4);
    if (/(.)\1{2,}/.test(pw)) { pts--; tips.push('Avoid repeating the same character'); }
    if (hasSeq(pw)) { pts--; tips.push('Avoid sequences like “abcd” or “1234”'); }
    if (personal.some((t) => bare.includes(t))) { pts--; tips.push('Don’t include your name or email'); }
    if (len < 12) tips.push('Make it 12+ characters for a big boost');
    if (classes < 3) tips.push('Mix upper & lower case, numbers and symbols');
    else if (!symbol) tips.push('Add a symbol such as ! or #');
    const score = Math.max(1, Math.min(4, pts));
    return { score, label: LABELS[score], ok: score >= 2, tips: score >= 4 ? [] : tips, checks };
  }
  function problem(pw, ctx) {   // user-facing message, or null when the password is acceptable
    pw = String(pw || '');
    if (pw.length < 8) return 'Password must be at least 8 characters';
    if (pw.length > 200) return 'Password is too long (200 characters max)';
    const r = evaluate(pw, ctx);
    return r.ok ? null : 'Password is too easy to guess. ' + (r.tips[0] || 'Try a longer, more varied password.');
  }
  return { evaluate, problem, LABELS };
});
