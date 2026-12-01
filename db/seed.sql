INSERT INTO users (name) VALUES ('Asha'), ('Ravi');

INSERT INTO products VALUES (101, 'Laptop'), (102, 'Headphones');
INSERT INTO posts    VALUES (55,  'Laptop Buying Guide'), (101, 'Best Headphones of 2026');  -- post 101 vs product 101!
INSERT INTO videos   VALUES (88,  'Laptop Setup Tutorial');

-- The same five comments, stored both ways.

-- DESIGN 1: one table per parent kind
INSERT INTO product_comments (user_id, product_id, body) VALUES
  (1, 101, 'Great product'),
  (2, 101, 'Good build quality');
INSERT INTO post_comments (user_id, post_id, body) VALUES
  (2,  55, 'Useful article'),
  (1, 101, 'Agree with the top pick');
INSERT INTO video_comments (user_id, video_id, body) VALUES
  (1,  88, 'Nice tutorial');

-- DESIGN 2: one polymorphic table
INSERT INTO comments (user_id, commentable_type, commentable_id, body) VALUES
  (1, 'product', 101, 'Great product'),
  (2, 'post',     55, 'Useful article'),
  (1, 'video',    88, 'Nice tutorial'),
  (2, 'product', 101, 'Good build quality'),
  (1, 'post',    101, 'Agree with the top pick');
