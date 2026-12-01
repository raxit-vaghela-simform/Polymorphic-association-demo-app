// The parent kinds a comment can belong to.
//
// In the POLYMORPHIC design, the database only stores the text 'product',
// 'post' or 'video' in comments.commentable_type. What that text MEANS
// (which table to look in) is defined here, in application code, not in the schema.
//
//   - Security: table names come from this fixed list, never from user input.
//   - Adding a kind = add a line here + widen the CHECK in schema.sql.
export const TARGETS = {
  product: { table: 'products', nameColumn: 'name' },
  post:    { table: 'posts',    nameColumn: 'title' },
  video:   { table: 'videos',   nameColumn: 'title' },
};

export const isKnownType = (type) => Object.hasOwn(TARGETS, type);
