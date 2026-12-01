-- ============================================================================
-- Polymorphic association demo schema
--
-- Two designs for the SAME feature ("users comment on products, posts, videos"):
--
--   DESIGN 1  product_comments         ONE TABLE PER PARENT KIND,
--             post_comments            each with a real foreign key
--             video_comments           (the usual way, without polymorphism)
--
--   DESIGN 2  comments                 ONE table for every kind, polymorphic:
--                                      (commentable_type, commentable_id), no FK
--
-- Re-runnable: drops everything first.
-- ============================================================================
DROP TABLE IF EXISTS comments, product_comments, post_comments, video_comments,
                     comments_fk, sellers, products, posts, videos, users CASCADE;
DROP SEQUENCE IF EXISTS demo_product_ids;

CREATE TABLE users (
  id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL
);

-- The three parent tables. Ids can collide across tables
-- (product 101 and post 101 both exist), so an id alone is ambiguous.
CREATE TABLE products (id BIGINT PRIMARY KEY, name  TEXT NOT NULL);
CREATE TABLE posts    (id BIGINT PRIMARY KEY, title TEXT NOT NULL);
CREATE TABLE videos   (id BIGINT PRIMARY KEY, title TEXT NOT NULL);

-- Ids for products the live scenarios create. A sequence never reuses an id.
CREATE SEQUENCE demo_product_ids START 900;


-- ============================================================================
-- DESIGN 1: SEPARATE TABLES. One comments table per parent kind.
-- Each has a REAL foreign key, so Postgres guarantees the parent exists.
-- (Default ON DELETE NO ACTION: a parent that still has comments can't be deleted.)
-- The catch: the same columns, three times over. A 4th kind = a 4th table.
-- ============================================================================
CREATE TABLE product_comments (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id),
  product_id BIGINT NOT NULL REFERENCES products(id),   -- real FK
  body       TEXT   NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX product_comments_parent_idx ON product_comments (product_id, id DESC);

CREATE TABLE post_comments (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id),
  post_id    BIGINT NOT NULL REFERENCES posts(id),      -- real FK
  body       TEXT   NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX post_comments_parent_idx ON post_comments (post_id, id DESC);

CREATE TABLE video_comments (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id),
  video_id   BIGINT NOT NULL REFERENCES videos(id),     -- real FK
  body       TEXT   NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX video_comments_parent_idx ON video_comments (video_id, id DESC);


-- ============================================================================
-- DESIGN 2: POLYMORPHIC. One comments table for every parent kind.
-- Two columns replace the three tables above:
--   commentable_type  takes the place of the table name
--   commentable_id    takes the place of product_id / post_id / video_id
-- ============================================================================
CREATE TABLE comments (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id          BIGINT NOT NULL REFERENCES users(id),  -- normal FK: still enforced
  commentable_type TEXT   NOT NULL,                       -- WHICH table? 'product' | 'post' | 'video'
  commentable_id   BIGINT NOT NULL,                       -- WHICH row?   just a number, NOT a foreign key
  body             TEXT   NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- The CHECK validates the LABEL only. It cannot look inside products/posts/videos,
  -- so ('product', 99999) is accepted even if product 99999 does not exist.
  CONSTRAINT comments_type_chk CHECK (commentable_type IN ('product', 'post', 'video'))
);

-- One composite index serves "comments for parent X" for every kind.
CREATE INDEX comments_target_idx ON comments (commentable_type, commentable_id, id DESC);
