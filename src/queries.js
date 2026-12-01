// "Show every comment, with the name of the thing it belongs to."
// The same question, asked of each design.

// DESIGN 1 (separate tables): each table joins its own parent with a normal JOIN
// (the FK guarantees a match), then UNION ALL stitches the three tables together.
// A new kind means another UNION ALL block.
export const SEPARATE_FEED = `
SELECT 'product' AS kind, c.id, c.product_id AS parent_id, c.body, p.name AS parent_name
FROM product_comments c JOIN products p ON p.id = c.product_id
UNION ALL
SELECT 'post', c.id, c.post_id, c.body, po.title
FROM post_comments c JOIN posts po ON po.id = c.post_id
UNION ALL
SELECT 'video', c.id, c.video_id, c.body, v.title
FROM video_comments c JOIN videos v ON v.id = c.video_id
ORDER BY kind, id`;

// DESIGN 2 (polymorphic): Postgres can't "JOIN on commentable_type", because a
// column value can't choose a table. So we LEFT JOIN every parent table and only
// match the one whose type fits. A new kind means editing this query.
// parent_name = NULL means the parent row is gone: an ORPHAN.
export const POLYMORPHIC_FEED = `
SELECT c.id, c.commentable_type, c.commentable_id, c.body,
       COALESCE(p.name, po.title, v.title) AS parent_name
FROM comments c
LEFT JOIN products p ON c.commentable_type = 'product' AND p.id  = c.commentable_id
LEFT JOIN posts   po ON c.commentable_type = 'post'    AND po.id = c.commentable_id
LEFT JOIN videos   v ON c.commentable_type = 'video'   AND v.id  = c.commentable_id
ORDER BY c.id`;
