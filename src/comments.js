// ============================================================================
//  comments.js: THE file for the code walkthrough.
//
//  The same feature written two ways:
//    DESIGN 1  Separate tables product_comments / post_comments / video_comments, real FKs
//    DESIGN 2  Polymorphic     one `comments` table + (commentable_type, commentable_id)
// ============================================================================
import { query } from './db.js';
import { TARGETS } from './targets.js';


// ----------------------------------------------------------------------------
// DESIGN 1: SEPARATE TABLES (the usual way, without polymorphism)
// ----------------------------------------------------------------------------

// One table per kind means one INSERT per kind.
// A 4th kind (e.g. seller) needs a new table AND a new line in each of these maps.
const INSERT_SQL = {
  product: `INSERT INTO product_comments (user_id, product_id, body) VALUES ($1, $2, $3) RETURNING id, product_id, body`,
  post:    `INSERT INTO post_comments    (user_id, post_id,    body) VALUES ($1, $2, $3) RETURNING id, post_id, body`,
  video:   `INSERT INTO video_comments   (user_id, video_id,   body) VALUES ($1, $2, $3) RETURNING id, video_id, body`,
};

const SELECT_SQL = {
  product: `SELECT id, body FROM product_comments WHERE product_id = $1 ORDER BY id DESC`,
  post:    `SELECT id, body FROM post_comments    WHERE post_id    = $1 ORDER BY id DESC`,
  video:   `SELECT id, body FROM video_comments   WHERE video_id   = $1 ORDER BY id DESC`,
};

export async function addSeparateComment(type, parentId, userId, body) {
  // No "does the parent exist?" query needed: we just INSERT.
  // The foreign key makes Postgres itself reject a missing parent.
  try {
    const { rows } = await query(INSERT_SQL[type], [userId, parentId, body]);
    return rows[0];
  } catch (err) {
    if (err.code === '23503') return null; // 23503 = foreign key violation -> 404
    throw err;
  }
}

export async function listSeparateComments(type, parentId) {
  const { rows } = await query(SELECT_SQL[type], [parentId]);
  return rows;
}


// ----------------------------------------------------------------------------
// DESIGN 2: POLYMORPHIC
// ----------------------------------------------------------------------------

// Add a comment to a product, post OR video. One function, one table, one INSERT.
export async function addPolymorphicComment(type, parentId, userId, body) {
  // Step 1: make sure the parent exists.
  // commentable_id has no foreign key, so the database will NOT check this for us.
  // `table` comes from our fixed TARGETS list, never from the user.
  const { table } = TARGETS[type];
  const parent = await query(`SELECT id FROM ${table} WHERE id = $1`, [parentId]);
  if (parent.rowCount === 0) return null; // -> 404

  // ⚠ This check and the INSERT below are two separate statements. Another request
  //   can delete the parent in between, leaving an orphan comment (see the "race" scenario).

  // Step 2: insert. The SQL is identical for every kind; only the VALUES change.
  const { rows } = await query(
    `INSERT INTO comments (user_id, commentable_type, commentable_id, body)
     VALUES ($1, $2, $3, $4)
     RETURNING id, commentable_type, commentable_id, body`,
    [userId, type, parentId, body],
  );
  return rows[0];
}

// Read the comments of one parent. Simple, and one index covers every kind.
export async function listPolymorphicComments(type, parentId) {
  const { rows } = await query(
    `SELECT id, body
     FROM comments
     WHERE commentable_type = $1 AND commentable_id = $2
     ORDER BY id DESC`,
    [type, parentId],
  );
  return rows;
}
