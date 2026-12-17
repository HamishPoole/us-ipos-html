# US IPO tracker

A TypeScript dashboard for exploring US IPO returns from the listing-day close. The four views share a dated snapshot. Successful IPOs have a positive six-month return. Unsuccessful IPOs include flat and negative returns. Both views require an eligible comparison with observed endpoints.

## Local development

Use Node.js 22.12+ and npm. Install Google Chrome for the browser tests.

```sh
npm ci
make dev
```

Open http://localhost:8081. Vite prints the selected port if 8081 is busy.

## Build and test

Run `make check` to type-check the frontend, build all pages and exercise the production output in headless Chrome. Run `npm run preview` to inspect the built site. Serve the entire `dist/` directory over HTTP.

## Source and data

- `index.html`, `successful.html` and `treemap.html` define the views. The unsuccessful view uses `index.html?view=unsuccessful`.
- `frontend/` contains the TypeScript charts, filters, outcome logic and tables. Shared and page-specific styles live in `assets/`.
- `data/` contains versioned JSON snapshots, including historical paths and precomputed statistics. The app needs no brokerage credentials.

## Refresh from local archives

Run `make refresh` from this checkout inside ibkr_db, or `make refresh IBKR_ROOT=/path/to/ibkr_db` elsewhere. The command uses the ibkr_db virtual environment and its screen, `data/ipo_refresh/new_listings.csv`, profiles, daily cache and newest dated Gateway history per ticker. It rebuilds both reports in a temporary directory, validates the comparison cohorts and builds the site. A partial download retains earlier histories for absent tickers. Older cutoffs and lost listings stop the import.

To extend the local archive, run `venv/bin/python scripts/ipo_fundamentals.py` in ibkr_db after updating its EODHD snapshot, then `venv/bin/python scripts/pull_ipo_workbook.py` with the read-only Gateway connected. Run `make refresh` in this project afterwards. To import an existing report pair directly, use `python3 scripts/import-reports.py ../reports`. Review the data diff and run `make check` before committing both snapshots.

Recent IPOs uses available listing-day paths. The six-month views require both endpoint prices. The treemap includes all classified listings, sizes tiles by count and computes medians only from available eligible returns. Click through four GICS levels to open a company in the tracker.

## GICS classifications

`data/gics.json` maps ticker and IPO date to an issuer and eight-digit code. The importer resolves the four code prefixes using the [MSCI August 2024 hierarchy](https://www.msci.com/indexes/documents/methodology/0_MSCI_Global_Industry_Classification_Standard_GICS_Methodology_20240801.pdf). New listings appear as Pending until you add a mapping and refresh again. Check issuer identity against the listing date because symbols can be reused.

EODHD indicates a sub-industry from the archived fundamentals profile. Inferred marks a provisional business activity mapping where coverage was missing or inconsistent. These are snapshot classifications and can differ from historical assignments at listing. Shell companies have no code. Sector charts include inferred rows and omit shells. The overall return comparison retains its original population.
