// Rule tests: semgrep --test .semgrep   (this file is never shipped; .semgrepignore keeps it out of normal scans)
const pnr = 'K7Q2ZP';
const user = { pnr };

// ruleid: pnr-in-url
fetch(`https://api.example/bookings?pnr=${pnr}`);
// ruleid: pnr-in-url
fetch(`/api/bookings/${user.pnr}`);
// ruleid: pnr-in-url
fetch('/api/bookings/' + user.pnr);
// ok: pnr-in-url
fetch('/api/me/booking', { headers: { 'x-pnr': pnr } });

// ruleid: pnr-in-console-log
console.log(user.pnr);
// ruleid: pnr-in-console-log
console.error(`lookup failed for ${pnr}`);
// ruleid: pnr-in-console-log
console.info({ pnr: user.pnr, status: 'ok' });
// ok: pnr-in-console-log
console.log('booking service listening');

// ruleid: token-in-url
const ws = new WebSocket('wss://bff.example/live?token=abc');
// ok: token-in-url
ws.send(JSON.stringify({ type: 'auth', token: 'abc' }));
