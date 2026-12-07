# Module 4 · Campus Facilities & Student Life

This module covers UTAR Kampar Campus. It uses HTML, CSS, vanilla JavaScript and Bootstrap for the UI, and Node.js, Express and MySQL 8 for the API and data. Open this folder in Visual Studio Code for development.

## Run locally

1. Start MySQL 8. Use a local account that can create the `utar_module4` database and its tables during setup.
2. In PowerShell, from this folder, run:

   ```powershell
   Copy-Item .env.example .env
   ```

   Set your MySQL credentials in `.env`. This file is ignored by Git.
3. Run:

   ```powershell
   npm.cmd ci
   npm.cmd run db:setup
   npm.cmd start
   ```

4. Open http://localhost:3004/module4/ . Run `npm.cmd test` for the API contract tests. They use a test query adapter, so MySQL is required for the app but not those tests.

Database setup seeds source-linked records and preserves existing rows when rerun. UTAR DSA provider records supply published ranges and approximate distances. The MH Unilodge provider publishes room types and starting prices. Confirm current rates, availability and private-bathroom details with each provider. Listings without published room-level rent are excluded when applying a rental budget. Unpublished amenities are not inferred. Event entries direct users to the official schedule for the current intake.

## Shared website integration

Mount the page at `/module4/` and API on the same origin at `/api/module4/`. The shared project's Facilities menu can link to `/module4/` in the same browser tab. The shared chatbot can map questions to these structured endpoints and use their returned descriptions and sources. For a shared Express server export, import `createRouter` from `api.js` and mount it at `/api/module4` with a MySQL pool scoped to `utar_module4`. Serve the module's `public` directory at `/module4/` and Bootstrap's `dist/css` directory at `/module4/bootstrap/`.

| Method and path | Query parameters |
| --- | --- |
| GET /api/module4/facilities | Optional `q`, `category` |
| GET /api/module4/accommodation | Optional `budget` (RM/month), `roomType`, `distance` (km), `amenities` (comma-separated, all required) |
| GET /api/module4/accommodation/compare | `ids` (2–20 distinct comma-separated IDs) |
| GET /api/module4/student-life | `type` (clubs, events, international, faqs, or contacts), optional `q` and `category` |

Successful responses are JSON arrays. Input errors return HTTP 400 and `{"error":"…"}`. Missing comparison records return HTTP 404. A database failure returns HTTP 503. With a MySQL database, check a facility search for “library”, a maximum budget of RM350 plus Single and Private bathroom, a comparison between two different listings, and the Campus safety FAQ category.

The proposal's student usability study requires actual participants. Record those results separately after running the prototype.
