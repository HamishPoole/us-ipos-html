# US IPO tracker

A TypeScript dashboard for exploring US IPO returns from the listing-day close. The three views share a dated snapshot. Successful IPOs have a positive six-month return. Unsuccessful IPOs include flat and negative returns. Both views require an eligible comparison with observed endpoints.

## Local development

Use Node.js 22.12+ and npm. Install Google Chrome for the browser tests.

```sh
npm ci
make dev
```

Open http://localhost:8081. Vite prints the selected port if 8081 is busy.

## Build and test

Run `make check` to type-check the frontend, build both pages and exercise the production output in headless Chrome. Run `npm run preview` to inspect the built site. Serve the entire `dist/` directory over HTTP.

## Source and data

- `index.html` and `successful.html` define the views. The unsuccessful view uses `index.html?view=unsuccessful`.
- `frontend/` contains the TypeScript charts, filters, outcome logic and tables. Shared and page-specific styles live in `assets/`.
- `data/` contains versioned JSON snapshots, including historical paths and precomputed statistics. The app needs no brokerage credentials.

To refresh from the external ibkr_db pipeline, generate the matching tracker and winners reports with its `scripts/build_ipo_tracker_claude.py`. From this repository run the following with the directory containing both reports.

```sh
python3 scripts/import-reports.py ../reports
make check
```

Review the data diff and commit both JSON files together. The importer checks the cutoff and comparison cohorts. Raw brokerage downloads and workbook generation live in ibkr_db.
