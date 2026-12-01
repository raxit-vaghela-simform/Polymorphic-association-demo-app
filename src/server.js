// The HTTP API. Routes stay thin: validate input, call comments.js, return JSON.
//
//   GET  /api/:type/:id/comments   read one parent's comments (both designs)
//   POST /api/:type/:id/comments   add a comment             (both designs)
//   GET  /api/state                all rows, for the tables on screen
//   POST /api/scenarios/:name      run a pro/con scenario
//   POST /api/reset                re-apply schema.sql + seed.sql
import express from 'express';
import { fileURLToPath } from 'node:url';
import { pool, recordSql, as, resetDatabase } from './db.js';
import { isKnownType } from './targets.js';
import {
  addSeparateComment, listSeparateComments,
  addPolymorphicComment, listPolymorphicComments,
} from './comments.js';
import { SEPARATE_FEED, POLYMORPHIC_FEED } from './queries.js';
import { scenarios } from './scenarios.js';

const app = express();
app.use(express.json());
app.use(express.static(fileURLToPath(new URL('../public/', import.meta.url))));


// ---------------------------------------------------------------------------
// Add a comment.  e.g.  POST /api/product/101/comments  { "body": "Nice!" }
// The URL decides the type, so the client can't send an arbitrary table name.
// ---------------------------------------------------------------------------
app.post('/api/:type/:id/comments', async (req, res, next) => {
  const { type, id } = req.params;
  const body = String(req.body?.body ?? '').trim();
  const userId = 1; // demo: no login. A real app takes this from the session.

  // Validate before touching the database.
  if (!isKnownType(type)) return res.status(400).json({ error: `unknown type "${type}"` });
  if (!body || body.length > 500) return res.status(400).json({ error: 'comment must be 1-500 characters' });

  try {
    // The demo writes the same comment with BOTH designs, so they can be compared.
    const { result, log } = await recordSql(async () => {
      // DESIGN 1: the separate table for this kind. Its foreign key checks the parent.
      const separate = await as('SEPARATE', () => addSeparateComment(type, id, userId, body));
      if (!separate) return null;

      // DESIGN 2: the polymorphic table. Here our code has to check the parent itself.
      const polymorphic = await as('POLY', () => addPolymorphicComment(type, id, userId, body));
      return { separate, polymorphic };
    });

    if (!result) return res.status(404).json({ error: `${type} ${id} not found`, log });
    res.status(201).json({ ...result, log });
  } catch (err) { next(err); }
});


// ---------------------------------------------------------------------------
// Read one parent's comments.  e.g.  GET /api/post/55/comments
// ---------------------------------------------------------------------------
app.get('/api/:type/:id/comments', async (req, res, next) => {
  const { type, id } = req.params;
  if (!isKnownType(type)) return res.status(400).json({ error: `unknown type "${type}"` });

  try {
    const { result, log } = await recordSql(async () => ({
      separate:    await as('SEPARATE', () => listSeparateComments(type, id)),
      polymorphic: await as('POLY', () => listPolymorphicComments(type, id)),
    }));
    res.json({ ...result, log });
  } catch (err) { next(err); }
});


// ---------------------------------------------------------------------------
// Demo plumbing: table contents for the screen, scenarios, reset.
// ---------------------------------------------------------------------------
app.get('/api/state', async (_req, res, next) => {
  try {
    const [products, posts, videos, polymorphic, separate] = await Promise.all([
      pool.query('SELECT id, name  AS label FROM products ORDER BY id'),
      pool.query('SELECT id, title AS label FROM posts    ORDER BY id'),
      pool.query('SELECT id, title AS label FROM videos   ORDER BY id'),
      pool.query(POLYMORPHIC_FEED),
      pool.query(SEPARATE_FEED),
    ]);
    res.json({
      parents: { product: products.rows, post: posts.rows, video: videos.rows },
      polymorphic: polymorphic.rows,
      separate: separate.rows,
    });
  } catch (err) { next(err); }
});

app.post('/api/scenarios/:name', async (req, res, next) => {
  const scenario = scenarios[req.params.name];
  if (!scenario) return res.status(404).json({ error: 'no such scenario' });
  try {
    const { result, log } = await recordSql(() => scenario.run());
    res.json({ title: scenario.title, verdict: result, log });
  } catch (err) { next(err); }
});

app.post('/api/reset', async (_req, res, next) => {
  try { await resetDatabase(); res.json({ ok: true }); } catch (err) { next(err); }
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message, code: err.code });
});

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`Polymorphic demo on http://localhost:${port}`));
