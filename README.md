# Polymorphic Association Demo App

A small Node.js + PostgreSQL app that shows **polymorphic associations** working, and failing, in real time, with a short slideshow.

- **Slides** (`/slides.html`): the problem, definition, the separate-tables way, the polymorphic way, pros, cons, the trade-off, alternatives, and when to use it. Slides link straight into the matching live scenario.
- **Live demo** (`/`): the same feature, users commenting on products, posts and videos, built two ways:
  - **Design 1, separate tables:** `product_comments`, `post_comments`, `video_comments`, each with a real foreign key (the usual way, without polymorphism)
  - **Design 2, polymorphic:** one `comments` table with `commentable_type` + `commentable_id` (no foreign key)

  Posting a comment saves it with both designs (the matching separate table, then `comments`), so both are visible side by side. Every SQL statement sent to Postgres is shown in the on-screen log, and orphan rows turn red.

| Scenario | Shows (separate tables vs. polymorphic) |
|---|---|
| Show all comments with names | Three tables need a `UNION ALL`; one table needs a `LEFT JOIN` per kind |
| Add a 4th kind: seller | PRO: create a new table + index vs. widen one CHECK (rolled back afterwards) |
| Comment on a missing product | CON: FK violation `23503` vs. orphan accepted |
| Delete a product | CON: delete refused vs. silent orphan |
| Two requests at once | CON: two real connections; the app's existence check is raced and an orphan is committed |

## Run it

**You only need [Docker](https://docs.docker.com/get-docker/).** No Node.js, no Postgres install.

```bash
git clone https://github.com/raxit-vaghela-simform/Polymorphic-association-demo-app.git
cd Polymorphic-association-demo-app
docker compose up --build
```

Open **http://localhost:3000**. The first start creates the tables and sample data by itself.

- Stop: `Ctrl+C`, then `docker compose down`
- Start fresh: the **Reset data** button in the app, or `docker compose down -v` and start again
- Ports used: `3000` (app) and `5435` (Postgres). Free them first if something else uses them.

### For development (optional, needs Node 22+)

```bash
npm install
npm run db:up      # only the database, on localhost:5435
npm run db:reset   # apply db/schema.sql + db/seed.sql
npm run dev        # http://localhost:3000, restarts on file changes
```

Stop the Docker `app` container first (`docker compose stop app`), since it also uses port 3000.
To use your own Postgres instead, copy `.env.example` to `.env` and set `DATABASE_URL`.

**PgAdmin:** add a server with host `localhost`, port `5435`, database `polymorphic_demo`, user `demo`, password `demo`.

## Code map

Suggested walkthrough order:

| File | What to look at |
|---|---|
| `db/schema.sql` | Design 1 (three tables with real FKs) vs. Design 2 (`comments`, no FK on `commentable_id`, CHECK on the type) |
| `src/comments.js` | **The core.** Add/read a comment in each design. Separate: one INSERT per kind, and the FK does the checking. Polymorphic: one INSERT for every kind, but the app must check the parent exists |
| `src/targets.js` | Maps `'product'` → `products` table. In the polymorphic design this mapping lives in code, not in the schema |
| `src/server.js` | The API routes: validate → call `comments.js` → return JSON |
| `src/queries.js` | "All comments with parent names": `UNION ALL` of three tables vs. one `LEFT JOIN` per kind |
| `src/scenarios.js` | The pro/con scenarios, including the two-connection race |
| `src/db.js` | `query(sql, params)`, plus the plumbing that records SQL for the on-screen log |
