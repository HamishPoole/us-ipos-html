# US IPO tracker

## Deploy to Fly.io

The public dashboard runs at [us-ipos-html.fly.dev](https://us-ipos-html.fly.dev/).
Fly CLI authentication is the only credential the deploy needs.

Deploy:

```bash
npm ci
fly auth login
./fly-deploy.sh
```

The script validates `fly.toml`, builds the production pages, runs the Python and Chrome
tests, deploys through Fly's remote builder and checks that the main pages and data
archives respond over HTTPS.

First deployment only, create the Fly app (the name in `fly.toml` must be free):

```bash
fly apps create us-ipos-html
```

Diagnose a running deployment from this directory:

```bash
fly status
fly checks list
fly logs
```

To publish new data, run the local refresh (`make refresh`, see
[Refresh from local archives](#refresh-from-local-archives)), review the diff and run
`./fly-deploy.sh` again. The deployment has no data refresh job or persistent volume.

Local development (Node.js 22.12+, npm and Google Chrome for the browser tests):

```bash
npm ci
make dev     # http://localhost:8081
make check   # type-check, build and test the production output in headless Chrome
```

Vite prints the selected port if 8081 is busy. Run `npm run preview` to inspect the
built site, and serve the entire `dist/` directory over HTTP.

## Repository layout

- `index.html`, `successful.html`, `treemap.html` and the other root pages define the
  views. The unsuccessful view uses `index.html?view=unsuccessful`.
- `frontend/` — TypeScript charts, filters, outcome logic and tables. Shared and
  page-specific styles live in `assets/`.
- `data/` — versioned JSON snapshots, including historical paths and precomputed
  statistics. The app needs no brokerage credentials.
- `scripts/` — refresh and source pipelines run through the `Makefile`.
- `fly-deploy.sh`, `fly.toml`, `Dockerfile`, `Caddyfile` — the Fly.io deployment.

The Sydney app runs one shared 256 MB Machine with a minimum of one running. Fly
terminates HTTPS and Caddy serves the compiled site on internal port 8081. The readiness
route serves the dashboard entry page. Fingerprinted assets are immutable. HTML and named
data archives revalidate on each visit. The Docker context allows only deployment files
and the production assets in `dist/`.

All published pages and snapshot files are public. Browser-local notes and portfolios stay
on their original browser and origin.

---

A TypeScript dashboard for exploring US IPO returns from the listing-day close. The dashboard views include dated IPO snapshots and an independent analyst archive. Successful IPOs have a positive six-month return. Unsuccessful IPOs include flat and negative returns. Both views require an eligible comparison with observed endpoints.

See the [IPO research guide](RESEARCH.md) for the 50 analyses, their controls and the limits of the available evidence.

## IPO earnings comparisons

The tooltip shows USD millions of revenue, net income and estimated market value. The same inputs drive **Better fundamentals only**. Full 424B4 filings from the sibling `us-ipos-html-improve/.research/prospectus_full` cache, local amendments and annual statements in results filings fill gaps. An 8-K Item 2.02 or results-related 6-K can flag a newer disclosure while figures remain unverified. Missing exhibits supply no ratios. SEC cover-page share counts can supplement balance-sheet counts for eligible stocks. Listings with uncertain split adjustments retain missing valuations.

The last fallback uses EODHD annual USD statements matched by US ticker and exact IPO date. This requires a reported filing date on or after the period end. Vendor history may include subsequent revisions. The archive excludes listings without a corresponding trading path.

Hover over **Price path after listing** for the selected issuer and peer medians at the same session since each listing. All available GICS levels and the overall comparison start enabled. Each cell uses only peers with that ratio available. Market value is estimated from the session close and post-offering shares from Ritter or the prospectus. Where these are missing, eligible single-class listings can use later SEC balance-sheet shares from the filing date onward. P/E uses positive net income. Earnings yield includes negative net income. Net margin can be available without a share count.

The on-demand archive uses dated SEC fiscal-year data (up to 550 days old) and extracted annual or trailing-year prospectus amounts. Cached amendments supply earlier disclosures. Four consecutive, individually reported quarters can supply a trailing year. Hover to see the filing accession and share source. The comparison uses filing dates without intraday timestamps. It can mix fiscal periods, and changes in shares outstanding after listing can affect estimates. AGLT uses operating-company earnings and closing shares from the merger filings. FDVS uses CCHH accounts and post-consolidation shares. These listing dates represent trading starts for the new tickers. Source links are in `scripts/path_earnings.py`. Run `make refresh` to rebuild alongside the tracker and financials.

## Fundamentals screeners

Open **Screeners** for an editable Graham checklist, a four-rule value screen or a new custom screen. A 5% AAA yield is an example. Enter the desired yield in percentage points. The five-year P/E rule defaults to 0.4 times the highest annual average. Minimum passes of zero requires every enabled test. Missing observations never count as passes. Select a ticker to audit its inputs. Save named screens in browser storage or export the filtered results as CSV.

Choose **SQL screen** for a standalone SQLite query or expand **Custom fields and SQL** on a visual screen. The browser runs one read-only SELECT, WITH or WHERE filter over the local `stocks` snapshot. Return one row per market and ticker. Numeric aliases become rule options and export columns. The SQL selection runs first, followed by visual filters and pass counts. Queries time out after 12 seconds.

```sql
SELECT market, ticker, roe / NULLIF(pe, 0) AS quality
FROM stocks
WHERE pe BETWEEN 1 AND 20 AND roe >= 12
ORDER BY quality DESC
```

Use `make screener-refresh` to download SEC annual diluted EPS and the ticker directory with the parent project's SEC contact header, then build the archive. Use `make screener` for a cached rebuild and `make test-screener` to check history calculations. Both builds use local EODHD statements and market data, plus available IBKR price histories. The archive is a snapshot and requires a separate refresh. The page explains coverage, currency checks and historical data limitations.

## Buybacks

Open **Buybacks** and select **Large purchases** to find purchases reaching 2% of earlier outstanding shares or twice the positive combined spending in eight consecutive prior fiscal years. Select **Board increase** for explicit approvals. Capacity increases are inferred from changes in reported balances and can reflect tagging errors. Rows can overlap. Avoid adding them together.

The local US analyst job also runs the buyback scan. Use `make buybacks` for a standalone refresh. It uses the parent project's `.sec_user_agent` and caches public SEC XBRL frames under `.research/buybacks/`. Current NYSE and Nasdaq issuers are matched by CIK. The scanner looks back nine calendar quarters for standalone common stock payments, retired stock value and authorization balances. Reported cost and share counts must match the same period and filing. Quarterly percentage estimates require nearby share counts and exclude changes over 30% to reduce split distortions.

For additional dated purchases and approvals, list ticker symbols separated by whitespace in `data/buyback-watch.txt` (initially MU). This supplementary scan recognizes selected wording in the past year of 10-Q and 10-K filings. Coverage is partial and subject to reporting delays. Activity dates can precede publication. The monitor does not estimate remaining purchasing power from live prices.

## Analyst changes

Open **Analyst changes** to browse ASX, NYSE and Nasdaq actions. The initial watchlist contains ASX:REH and ASX:CSL. The default Risk watch shows rating downgrades, target cuts of at least 10% and negative reports from two or more distinct broker names over seven calendar days. The last rule uses all reports available through each report day. Thresholds are configurable. Use All actions and clear the date range to inspect the entire archive. Report dates, splits and incomplete coverage can affect comparisons.

The ASX collector reads public [Market Index Evening Wrap](https://www.marketindex.com.au/news/latest/evening-wrap) broker tables and checks news and archive sitemaps for missed reports over the last 35 days. It uses Sydney publication dates, keeps broker changes and target revisions, and records unmatched rows in the local report cache. Reviewed historical entries in `data/analyst-reports.json` take precedence. NYSE and Nasdaq changes come from Yahoo Finance via yfinance. Each successful request merges up to one year of observations into the local history. Coverage is partial. The browser flags reports, batch dates and EPS snapshots older than four days. A recent batch date only applies to that batch.

Listings and historical EPS estimates are read from the parent project's EODHD snapshot in `EODHD_db_codex/data/shared/fundamentals_12m.duckdb`. The collector does not download EODHD data. EPS comparisons refer to the provider’s historical estimate for each fiscal period.

Use **Import broker CSV** to supplement the browser locally. Supply one row per report with the exact template headers, ISO dates, listing keys such as ASX:CSL, action codes down/up/main/reit/init/resume/drop, positive targets in local currency or empty cells, and HTTPS source links. Browser imports, watchlists and optional email drafts stay in local storage. The WIP email panel only previews the most recent matching day. No sender, schedule or backend recipient database is enabled.

### Local analyst refresh

Use the parent virtual environment with duckdb, requests, beautifulsoup4, lxml and yfinance. Set `IBKR_ROOT` if the database and virtual environment are outside the parent directory.

- `make analysts` refreshes both feeds and atomically replaces `public/lab/analysts.gz`. Use `make analysts ANALYST_MARKET=asx` or `make analysts ANALYST_MARKET=us ANALYST_LIMIT=25` for smaller runs. By default up to 100 large US listings have priority within 600 attempts. The rest rotate by oldest attempt. Same-day attempts use UTC dates. Rate limiting or five consecutive unavailable responses stop a batch.
- `make analyst-schedule` installs user LaunchAgents on macOS. ASX runs Monday–Friday at 18:45 and US runs Tuesday–Saturday at 09:10 on the Mac’s local clock, assuming Sydney time. The user must be logged in. Check `make analyst-status` and `.research/analysts/{asx.log,us.log,health.json,last-run.json}`. Remove both jobs with `make analyst-unschedule`.
- `make analyst-archive` rebuilds from cached observations and the local database. CSV files in `.research/analysts/imports/` enter the public archive on rebuild. Only place publishable files there. Run `make test-analysts` for offline collector tests.
- Reload Analyst changes under `npm run dev` to see updated data. Static builds need a rebuild to include new observations. The jobs do not push, deploy, refresh Fly or send email.


## Data

Open **Data** to search financial statements, IPO terms, Ritter factors, institutional ownership or SEC records. Switch between annual and quarterly observations, select all periods, filter numeric fields or download all matching rows as CSV. Dollar amounts are in millions unless marked per share. Select a period to inspect its source accessions and a ticker to open issuer research or institutional holdings.

SEC statements use the latest disclosed value for each field by the selected date, excluding proxy statements. **Before each IPO** restricts filings to dates strictly before each listing. Coverage is sparse for this setting. The Ritter table separately includes prospectus revenue where available. The date limits listings for snapshot fields. The Strategy Lab link carries the filtered ticker set, so choosing companies using later results can introduce hindsight.

## Company Research, Strategy Lab and Backtesting

The [feature guide](FEATURES.md) maps all 100 proposals to their views, methods and coverage limitations. Use the Analysis selector in each new tab. Workspace stores watchlists, screen URLs, journal entries and comparison baselines locally. Clearing site storage also clears these records, paper portfolios and payout overrides. Shared links can contain the selected ticker list and manual scenario inputs.

Deploy all of `dist/lab/` with the site. The 500 KB compressed budget counts the dashboard code, HTML, styles, report snapshots and latest ownership file. Tests separately report the on-demand lab archives and historical ownership files. Opening a new research tab fetches the price archive. Additional archives load according to the analysis and saved watchlists.

`make sources` refreshes public inputs in the local research cache, including SEC Companyfacts, Nasdaq IPO calendars and market series. It uses the parent project's SEC user agent. Failed requests can leave earlier snapshots in place. Check the source log. The yield and volatility series fall back to Yahoo Finance ^TNX and ^VIX when FRED files are unavailable. `make refresh` rebuilds the price archive from the selected local histories, then generates the issuer, financial, calendar, ownership audit and insider archives. The current snapshot covers 834 listings, 770 daily price paths, 675 SEC issuer histories, 594 issuers with usable financial or share facts and 6,557 insider transaction rows. Missing coverage can be systematic.

Replay limits dated observations to the chosen cutoff. The listing universe, sector assignments, ranks and other static listing inputs can reflect later information. Historical IPO calendars are incomplete. The simulator uses closing prices, prior-session capacity, whole shares and explicit transaction assumptions. It carries unresolved holdings at their last observed price until a quote or manual payout becomes available. Performance is hypothetical and can be biased by gaps, revisions, exclusions and stale prices.

## IPO research

Expand **IPO research** on Overview, Successful IPOs, Unsuccessful IPOs or GICS Treemap. Choose a factor, return horizon, entry price and cohort. Controls apply inside the explorer. The outcome tabs start on their six-month cohort. Use All listings for comparisons before conditioning on outcomes. Deal data shows the issuer-level inputs. The treemap also offers first-day returns, price revisions, operating margins, concentration and six-month market excess.

The site ships precomputed research data and loads it on demand. Run `make sources` before the first local refresh and when new filings or market series become available. It uses the parent project's Python environment, SEC submissions archive and configured SEC user agent. The ignored `.research/` cache holds prospectus text, the [Ritter IPO Initiative](https://site.warrington.ufl.edu/ritter/ipo-data/) monthly series and underwriter ranks, plus FRED [SP500](https://fred.stlouisfed.org/series/SP500) and [CPIAUCNS](https://fred.stlouisfed.org/series/CPIAUCNS). Founding dates come from the Field–Ritter dataset at `reference/ritter/IPO-age.xlsx`. Update that workbook in the parent repository for new cohorts.

Run `make refresh` to regenerate the three JSON snapshots and `make check` to verify the browser views, calculations, prospectus parsing and 500 KB gzip budget. Newly discovered tickers may require a second source pass after their SEC submissions enter the local archive. Review sparse or ambiguous records against their SEC accessions. Listing-specific evidence for sponsorship and listing method lives in `data/listing-evidence.json`. Ranks use the latest available vintage through 2025. Earlier preliminary ranges, delistings and corporate actions may be missing. The Ritter preset approximates the published screens with available fields.

## Ownership

Open **Ownership** for the selected issuer’s latest 13F snapshot. The default is Rivian when included. Use the ticker or company name to switch issuers. Major ranks managers by shares, Concentrated by 13F portfolio weight, Buying by increases and Selling by decreases including exits. Download CSV exports the displayed group. Eight-quarter manager charts load prior holdings on request. These are institutional manager reports and cannot distinguish individual mutual funds. Percentage ownership requires a comparable outstanding share count. Use **All IPOs** for the cross-sectional overview. Use the Analysis selector to see quarterly transitions, the ownership Factor Explorer, fundamentals, manager outcomes, overlap, individual holdings and scheduled lock-up events. The manager view starts returns at the next trading close after each manager’s last filing in the reporting window. The common cutoff and all cross-sectional analyses use the next trading close after the second month following quarter end. IPO coverage, amendments, security mappings and denominator availability can change across quarters.

Run `make sources` to cache the public SEC archives and quarter-end XBRL share frames. The refresh uses the parent 13F targets and raw archives, Ritter workbook, EODHD snapshots, SEC submissions and the same price series as the tracker. Reviewed issuer and security-class matches are keyed by listing in `data/ownership-identifiers.json` with the source archive. An explicit null identifies a duplicate alias. The site builds from the committed files without these parent sources.

Deploy the full `dist/` tree, including `ownership/*.gz`. The 500 KB dashboard budget includes the latest snapshot. Historical observations, manager lookups and individual quarter files are fetched separately on demand. Tests report their combined bytes and check each file against a 1.5 MB limit. The browser decompresses these files with DecompressionStream.

## Refresh from local archives

Run `make refresh` from this checkout inside ibkr_db, or `make refresh IBKR_ROOT=/path/to/ibkr_db` elsewhere. The command uses the ibkr_db virtual environment and its screen, `data/ipo_refresh/new_listings.csv`, profiles, daily cache and newest dated Gateway history per ticker. It rebuilds both reports in a temporary directory, validates the comparison cohorts and builds the site. A partial download retains earlier histories for absent tickers. Older cutoffs and lost listings stop the import.

To extend the local archive, run `venv/bin/python scripts/ipo_fundamentals.py` in ibkr_db after updating its EODHD snapshot, then `venv/bin/python scripts/pull_ipo_workbook.py` with the read-only Gateway connected. Run `make refresh` in this project afterwards. To import an existing report pair directly, use `python3 scripts/import-reports.py ../reports`. Direct import requires matching research keys and cutoff dates. Review the data diff and run `make check` before committing.

Recent IPOs uses available listing-day paths. The six-month views require both endpoint prices. The treemap includes all classified listings, sizes tiles by count and computes medians only from available eligible returns. Click through four GICS levels to open a company in the tracker.

## GICS classifications

`data/gics.json` maps ticker and IPO date to an issuer and eight-digit code. The importer resolves the four code prefixes using the [MSCI August 2024 hierarchy](https://www.msci.com/indexes/documents/methodology/0_MSCI_Global_Industry_Classification_Standard_GICS_Methodology_20240801.pdf). New listings appear as Pending until you add a mapping and refresh again. Check issuer identity against the listing date because symbols can be reused.

EODHD indicates a sub-industry from the archived fundamentals profile. Inferred marks a provisional business activity mapping where coverage was missing or inconsistent. These are snapshot classifications and can differ from historical assignments at listing. Shell companies have no code. Sector charts include inferred rows and omit shells. The overall return comparison retains its original population.
