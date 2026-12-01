// Pro/con scenarios. Each runs real SQL on BOTH designs so the outcome is side by side:
//   SEPARATE  -> product_comments (design 1: one table per kind, real FK)
//   POLY      -> comments         (design 2: polymorphic, no FK)
//
// query()    runs SQL and throws on error
// tryQuery() runs SQL that is EXPECTED to maybe fail; returns null instead of throwing
// as(label, fn) only labels the queries in the on-screen SQL log
import { pool, query, tryQuery, as, note } from './db.js';
import { SEPARATE_FEED, POLYMORPHIC_FEED } from './queries.js';

// Creates a throwaway product for a scenario and returns its id.
async function newProduct(name) {
  const { rows } = await query(
    `INSERT INTO products (id, name) VALUES (nextval('demo_product_ids'), $1) RETURNING id`, [name]);
  return rows[0].id;
}

// Borrow two separate database connections: two "users" at the same moment.
async function withTwoConnections(fn) {
  const a = await pool.connect();
  const b = await pool.connect();
  a.label = 'A'; b.label = 'B'; // shown in the SQL log
  try { return await fn(a, b); }
  finally { delete a.label; delete b.label; a.release(); b.release(); }
}

export const scenarios = {

  // CON: a comment can point at a parent that does not exist.
  'orphan-insert': {
    title: 'Insert a comment for product 99999 (does not exist)',
    async run() {
      const separate = await as('SEPARATE', () => tryQuery(
        `INSERT INTO product_comments (user_id, product_id, body)
         VALUES (1, 99999, 'Comment on a ghost')`));

      const poly = await as('POLY', async () => {
        note('The CHECK only validates the word "product". Nothing checks the id.');
        return tryQuery(
          `INSERT INTO comments (user_id, commentable_type, commentable_id, body)
           VALUES (1, 'product', 99999, 'Comment on a ghost')`);
      });

      return {
        separate: separate ? 'Accepted' : 'Rejected by the foreign key (error 23503)',
        poly: poly ? 'Accepted: an orphan comment was saved' : 'Rejected',
      };
    },
  },

  // CON: deleting a parent leaves its comments behind.
  'delete-parent': {
    title: 'Delete a product that has comments',
    async run() {
      const deleted = await as('SEPARATE', async () => {
        const id = await newProduct('Flash-sale item');
        await query(`INSERT INTO product_comments (user_id, product_id, body)
                     VALUES (2, $1, 'Is this still in stock?')`, [id]);
        const result = await tryQuery('DELETE FROM products WHERE id = $1', [id]);
        note('Want the comments deleted too? Declare the FK with ON DELETE CASCADE.');
        return result;
      });

      await as('POLY', async () => {
        const id = await newProduct('Flash-sale item');
        await query(`INSERT INTO comments (user_id, commentable_type, commentable_id, body)
                     VALUES (2, 'product', $1, 'Is this still in stock?')`, [id]);
        await query('DELETE FROM products WHERE id = $1', [id]);
        note('Delete succeeded. The comment still says product ' + id + ', which is gone.');
      });

      return {
        separate: deleted ? 'Deleted' : 'Delete refused: comments still reference it (error 23503)',
        poly: 'Product deleted; its comment is now an orphan',
      };
    },
  },

  // CON: "check the parent exists, then insert" can be beaten by a concurrent delete.
  race: {
    title: 'Two requests at once: A adds a comment while B deletes the product',
    async run() {
      // ----- SEPARATE TABLE: Postgres checks the FK at insert time.
      const sepCommitted = await as('SEPARATE', async () => {
        const id = await newProduct('Limited drop');
        return withTwoConnections(async (A, B) => {
          await query('BEGIN', [], { client: A });
          await query('SELECT id FROM products WHERE id = $1', [id], { client: A });
          await query('DELETE FROM products WHERE id = $1', [id], { client: B });
          const inserted = await tryQuery(
            `INSERT INTO product_comments (user_id, product_id, body)
             VALUES (1, $1, 'Ordered one!')`, [id], { client: A });
          await query(inserted ? 'COMMIT' : 'ROLLBACK', [], { client: A });
          return !!inserted;
        });
      });

      // ----- POLYMORPHIC: the app checks first, and still ends up with an orphan.
      const polyCommitted = await as('POLY', async () => {
        const id = await newProduct('Limited drop');
        return withTwoConnections(async (A, B) => {
          await query('BEGIN', [], { client: A });
          await query('SELECT id FROM products WHERE id = $1', [id], { client: A });
          note('A: product exists, go ahead…   B: meanwhile, delete the product:');
          await query('DELETE FROM products WHERE id = $1', [id], { client: B });
          note('A: now insert the comment:');
          const inserted = await tryQuery(
            `INSERT INTO comments (user_id, commentable_type, commentable_id, body)
             VALUES (1, 'product', $1, 'Ordered one!')`, [id], { client: A });
          await query(inserted ? 'COMMIT' : 'ROLLBACK', [], { client: A });
          return !!inserted;
        });
      });

      return {
        separate: sepCommitted ? 'Insert succeeded' : 'Insert rejected by the foreign key: no orphan possible',
        poly: polyCommitted ? 'Both requests succeeded, and an orphan comment was committed' : 'Insert failed',
      };
    },
  },

  // PRO: adding a new parent kind is cheap in the polymorphic design.
  'new-kind': {
    title: 'Add a 4th parent kind: seller',
    async run() {
      // Runs in a transaction and is rolled back, so the demo can be repeated.
      const client = await pool.connect();
      try {
        await query('BEGIN', [], { client });
        await query('CREATE TABLE sellers (id BIGINT PRIMARY KEY, name TEXT NOT NULL)', [], { client });

        await as('SEPARATE', async () => {
          note('A whole new table, with its own FK and index:');
          await query(`CREATE TABLE seller_comments (
            id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            user_id   BIGINT NOT NULL REFERENCES users(id),
            seller_id BIGINT NOT NULL REFERENCES sellers(id),
            body      TEXT   NOT NULL)`, [], { client });
          await query('CREATE INDEX seller_comments_parent_idx ON seller_comments (seller_id, id DESC)', [], { client });
          note('Code: +1 INSERT, +1 SELECT, +1 UNION ALL block in the feed query.');
        });

        await as('POLY', async () => {
          note('Same comments table. Just allow one more label:');
          await query(`ALTER TABLE comments
            DROP CONSTRAINT comments_type_chk,
            ADD  CONSTRAINT comments_type_chk
                 CHECK (commentable_type IN ('product', 'post', 'video', 'seller'))`, [], { client });
          note('Code: +1 line in TARGETS, +1 LEFT JOIN in the feed query.');
        });

        await query('ROLLBACK', [], { client });
      } finally {
        client.release();
      }
      return {
        separate: 'Create a new table + index (and new SQL in the code)',
        poly: 'Widen 1 CHECK constraint. No new table.',
      };
    },
  },

  // PRO + CON: reading one parent is easy; a mixed feed is clunkier.
  'mixed-feed': {
    title: 'Show every comment with its parent name',
    async run() {
      const separate = await as('SEPARATE', async () => {
        note('Three tables, glued together with UNION ALL:');
        return query(SEPARATE_FEED);
      });
      const poly = await as('POLY', async () => {
        note('One table, but one LEFT JOIN per kind (a column value can\'t pick a table):');
        return query(POLYMORPHIC_FEED);
      });
      const orphans = poly.rows.filter((r) => r.parent_name === null).length;
      return {
        separate: `${separate.rowCount} comments, 0 with a missing parent (the FK makes it impossible)`,
        poly: `${poly.rowCount} comments, ${orphans} with a missing parent`,
      };
    },
  },

};
