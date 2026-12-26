import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { beatShare, isPlayable, publicQuestion, spreadDots, unshuffle } from '../shared/public.ts';
import { newSlide, type Slide } from '../shared/types.ts';

const s = (type: Slide['type'], id: string, extra: Partial<Slide> = {}): Slide => ({ ...newSlide(type, id), question: `Question ${id}`, ...extra });
const DECK = [
  s('quiz', 'a', { options: ['Radios', 'Playing cards', '', 'Toys'], correct: 1, explanation: 'Kyoto, 1889.' }),
  s('mcq', 'poll', { options: ['x', 'y'] }),
  s('rank', 'r', { options: ['First', 'Second', 'Third', 'Fourth'], graded: true }),
  s('buzz', 'z', { accepted: ['Nike'] }),
  s('quiz', 'm', { options: ['2', '3', '4'], multi: true, corrects: [0, 1], correct: 0 }),
  s('heading', 'h'),
  s('quiz', 'blank', { options: ['', ''], correct: 0 }),
];

test('only finished questions with a right answer are playable', () => {
  assert.deepEqual(DECK.filter(isPlayable).map((x) => x.id), ['a', 'r', 'z', 'm']);
});

test('dots always add up, and one dot is one person in a small crowd', () => {
  assert.deepEqual(spreadDots([3, 0, 9]), [3, 0, 9]);
  for (const c of [[1, 1, 1000], [333, 333, 334], [7, 90, 8, 1]]) assert.equal(spreadDots(c).reduce((a, b) => a + b, 0), 100);
  assert.equal(beatShare([1, 1, 2, 0], 2), 50);
  assert.equal(beatShare([0, 0], 1), 0);
});

let base = '';
let close = async () => {};
let cookie = '';
let db: import('./db.ts').Db;
const call = async (path: string, body?: unknown, auth = false) => {
  const r = await fetch(`${base}/api${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: (await r.json()) as any, res: r };
};

before(async () => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = 'memory://';
  const { openDb } = await import('./db.ts');
  const { createServer } = await import('./app.ts');
  db = await openDb();
  const { server, io } = createServer(db, { serveStatic: false });
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  close = async () => { io.close(); server.close(); await db.close(); };
  const login = await call('/login', { password: 'classpulse' });
  cookie = login.res.headers.get('set-cookie')!.split(';')[0];
});
after(() => close());

const player = (n: number) => `player-${String(n).padStart(20, '0')}`;
async function publicDeck(title = 'What did they sell first?') {
  const { data } = await call('/presentations', { title, slides: DECK }, true);
  const on = await call(`/presentations/${data.id}/public`, { on: true }, true);
  return { id: data.id as string, pid: on.data.publicId as string, settings: on.data };
}

test('a public quiz: private until switched on, scored on the server, first goes only', async () => {
  const { id, pid, settings } = await publicDeck();
  assert.equal(settings.playable, 4);
  assert.equal((await call(`/presentations/${id}/public`, { on: true })).status, 401);

  const p = (await call(`/public/quiz/${pid}/plays`, { player: player(1) })).data;
  // Nothing sent to the player gives an answer away.
  assert.doesNotMatch(JSON.stringify(p), /correct"|Nike|Kyoto|graded|accepted/);
  assert.notDeepEqual(p.questions[1].options, ['First', 'Second', 'Third', 'Fourth']);
  assert.equal((await call(`/public/plays/${p.id}/certificate`, { name: 'Riya Sharma' })).status, 409);

  const say = (slideId: string, value: unknown) => call(`/public/plays/${p.id}/answers`, { slideId, value });
  assert.equal((await say('a', 2 + 7)).status, 400);
  const a = (await say('a', 1)).data;
  assert.deepEqual([a.correct, a.right, a.explanation, a.crowd], [true, [1], 'Kyoto, 1889.', [0, 0, 0, 0]]);
  assert.equal((await say('a', 0)).data.correct, true, 'the first answer stands');
  assert.equal((await say('poll', 0)).status, 410);
  const order = ['First', 'Second', 'Third', 'Fourth'].map((x) => p.questions[1].options.indexOf(x));
  assert.equal((await say('r', order)).data.correct, true);
  assert.equal((await say('z', null)).data.correct, false, 'running out of time is a miss');
  assert.equal((await say('m', [0, 1])).data.correct, true);

  const done = (await call(`/public/plays/${p.id}`)).data;
  assert.deepEqual([done.finished, done.score, done.total, done.dist], [true, 3, 4, [0, 0, 0, 0, 0]]);

  // The same browser again, and the teacher's own test, stay out of the crowd.
  for (const [who, auth] of [[1, false], [2, true], [3, false]] as const) {
    const q = (await call(`/public/quiz/${pid}/plays`, { player: player(who) }, auth)).data;
    for (const sl of ['a', 'r', 'z', 'm']) await call(`/public/plays/${q.id}/answers`, { slideId: sl, value: sl === 'a' ? 0 : null });
    if (who === 1) assert.equal(q.tryNo, 2);
    await call(`/public/plays/${q.id}`);
  }
  assert.equal((await call(`/public/quiz/${pid}`)).data.players, 2);
  const crowd = (await call(`/public/quiz/${pid}/plays`, { player: player(4) })).data;
  assert.deepEqual((await call(`/public/plays/${crowd.id}/answers`, { slideId: 'a', value: 3 })).data.crowd, [1, 1, 0, 0]);
  assert.deepEqual((await call(`/public/plays/${p.id}`)).data.dist, [1, 0, 0, 0, 0]);

  assert.equal((await call(`/public/plays/${p.id}/certificate`, { name: 'fuck off' })).status, 400);
  const c = (await call(`/public/plays/${p.id}/certificate`, { name: '  Riya   Sharma ', day: '1999-01-01' })).data;
  assert.deepEqual([c.kind, c.name, c.correct, c.total, c.hits, c.tryNo], ['completed', 'Riya Sharma', 3, 4, [true, true, false, true], 1]);
  assert.notEqual(c.day, '1999-01-01');
  const renamed = (await call(`/public/plays/${p.id}/certificate`, { name: 'Riya S. Sharma' })).data;
  assert.equal(renamed.code, c.code);

  // Switched off: no new plays, but certificates still check out, also after the deck is deleted.
  await call(`/presentations/${id}/public`, { on: false }, true);
  assert.equal((await call(`/public/quiz/${pid}`)).status, 404);
  assert.equal((await call(`/public/quiz/${pid}/plays`, { player: player(9) })).status, 404);
  assert.equal((await call(`/presentations/${id}/public`, { on: true }, true)).data.publicId, pid);
  await fetch(`${base}/api/presentations/${id}`, { method: 'DELETE', headers: { cookie } });
  const check = await call(`/certificates/${c.code.toLowerCase()}`);
  assert.equal(check.data.certificate.name, 'Riya S. Sharma');
  assert.equal(check.res.headers.get('x-robots-tag'), 'noindex');
  assert.equal((await call('/certificates/ABCD2345')).status, 404);
});

test('an untitled or empty deck can’t go public', async () => {
  const a = (await call('/presentations', { slides: DECK }, true)).data.id;
  assert.equal((await call(`/presentations/${a}/public`, { on: true }, true)).status, 400);
  const b = (await call('/presentations', { title: 'Polls', slides: [DECK[1]] }, true)).data.id;
  assert.equal((await call(`/presentations/${b}/public`, { on: true }, true)).status, 400);
});

test('passed certificates: pass mark checked on the server, names corrected in place, can be withdrawn', async () => {
  const slides = [DECK[0], DECK[2], DECK[3], DECK[4], s('tf', 'never')]; // 'never' wasn't asked, so it can't count against anyone
  await db.query("INSERT INTO sessions (id, title, join_code, slides, ended_at) VALUES ('s1', 'Brand history', '123456', $1::jsonb, now())", [JSON.stringify(slides)]);
  for (const [id, n] of [['p1', 3], ['p2', 1]] as const) {
    await db.query('INSERT INTO participants (id, session_id, nickname, token) VALUES ($1, $2, $3, $4)', [id, 's1', id, `secret-${id}`]);
    for (const sl of ['a', 'r', 'm'].slice(0, n)) await db.query("INSERT INTO responses (id, session_id, slide_id, participant_id, value, is_correct, answered_ms) VALUES ($1, 's1', $2, $3, '0'::jsonb, true, 900)", [`${id}${sl}`, sl, id]);
  }
  // A buzzer win doesn't lift anyone over the mark.
  await db.query("INSERT INTO responses (id, session_id, slide_id, participant_id, value, is_correct, answered_ms) VALUES ('p2z', 's1', 'z', 'p2', '0'::jsonb, true, 900)");
  const give = (people: unknown, extra = {}) => call('/sessions/s1/certificates', { teacher: 'A. Mehta', title: 'Brand history', passMark: 2, people, ...extra }, true);
  assert.equal((await call('/sessions/s1/certificates', { people: [] })).status, 401);
  assert.equal((await give([{ id: 'p2', name: 'Kabir Nair' }])).status, 400);
  assert.equal((await give([{ id: 'p1', name: 'Kabir Nair' }], { passMark: 4 })).status, 400);
  assert.equal((await call('/my-certificate', { token: 'secret-p1' })).data.code, null);
  assert.equal((await give([{ id: 'p1', name: 'Kabir' }])).status, 200);
  assert.equal((await give([{ id: 'p1', name: 'Kabir Nair' }])).status, 200);
  const list = (await call('/sessions/s1/certificates', undefined, true)).data;
  assert.equal(list.issued.length, 1);
  assert.equal(list.teacher, 'A. Mehta');
  const c = list.issued[0].certificate;
  assert.deepEqual([c.kind, c.name, c.correct, c.total, c.passMark], ['passed', 'Kabir Nair', 3, 3, 2]);
  assert.equal((await call('/my-certificate', { token: 'secret-p1' })).data.code, c.code);
  assert.equal((await call(`/certificates/${c.code}/withdraw`, {})).status, 401);
  assert.equal((await call(`/certificates/${c.code}/withdraw`, {}, true)).status, 200);
  assert.deepEqual((await call(`/certificates/${c.code}`)).data, { withdrawn: true });
  assert.equal((await call('/my-certificate', { token: 'secret-p1' })).data.code, null);
});

test('an order goes to the player shuffled and comes back as the deck’s own', () => {
  const q = publicQuestion(DECK[2]);
  assert.equal(q.kind, 'order');
  assert.deepEqual((unshuffle(DECK[2], [0, 1, 2, 3]) as number[]).map((i) => DECK[2].options[i]), q.options);
});
