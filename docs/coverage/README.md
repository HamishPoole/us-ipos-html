# Historical coverage audit · 19 December 2026

This local scan covers the parent `ibkr_db` workspace. Paths below are relative to that directory. The analysis used the current tracker and closing-price calendar ending 14 December 2026. No feed was refreshed and no values were added to the product.

## What to use first

Of 834 tracker listings, 673 have a plotted price path. Of those, 314 have at least one usable fundamental ratio at some point in sessions 0–120. **359 have none.** The remaining 161 listings have no plotted path and are a separate price or eligibility problem.

| Ratio available in at least one session | Listings |
|---|---:|
| Positive P/E | 85 |
| Earnings yield | 211 |
| Price to sales | 156 |
| Net margin | 259 |
| All four together in the same session | 71 |

The counts use dated disclosures, available closes and the current filter's share-count rules. Figures are upper bounds on the comparison pool. A peer still needs to be eligible, in the chosen GICS group and comparable at the selected session. A loss prevents a positive P/E even with complete data.

### 1. Recover historical IPO statements from the full text

`us-ipos-html-improve/.research/prospectus_full/` contains 610 full SEC 424B4 texts. All 610 match final accessions in the tracker research data. 569 belong to charted IPOs and **284** to the 359 with no ratios. The existing short prospectus cache in `us-ipos-html/.research/filings/` generally stops after the first 512 KB of HTML. The full text includes later financial statements and capitalization disclosures. The sibling downloader lives in `us-ipos-html-improve/pipeline/ipo_pipeline/sources/sec_full.py`.

An offline trial of the existing annual-summary parser on those 284 full documents produced [41 candidates](prospectus-review.csv). Of these, 31 already have a share basis at some point in the window. Review these first. The other 10 could still supply margins. These are unverified extraction hits. They do not establish an increase of 41 usable IPOs. Verify the year and column header, units, currency, operating issuer, historical versus pro forma results, consolidated income, share classes and accession before accepting. The full texts are flattened and may require the underlying HTML. A keyword hit alone establishes none of these.

For session zero, prefer pre-offer filings. A final prospectus filed later cannot be backdated. `finance_models/united_states/ipos/sec_filings/documents/` has 270 confirmed S-1/A or F-1/A files for 111 charted listings in the tracker’s 45-day matching window. The wider 90-day S-1/A manifest check identifies 113 charted listings including 51 with no ratios. The windows overlap. The current archive already uses some amendments.

### 2. Recover subsequent updates

The same SEC folder has 797 submissions indexes and 27,185 corporate manifest records for 793 tickers. The manifest ends 27 August 2026. Of the 359 gaps, 322 have an in-window report and 283 of these also have full prospectus text. **323 unique gaps have either source.** The other 36 need separate investigation. A filing is a lead, not a validated earnings statement.

- 121 gaps have an 8-K tagged Item 2.02. Start with those, especially the 92 with an existing share basis. Retrieve the referenced earnings exhibit where the primary filing only points to it.
- 161 gaps have a 6-K. Check interim duration, reporting currency, ADR ratio and issuer continuity. Do not annualize an isolated quarter.
- Use the earliest defensible public release for each version. Track amendments independently. Require the same basis and units when combining four quarters. Same-day SEC filing dates lack intraday timing.
- `us-ipos-html/.research/lab/` holds 794 cached CIK files. `public/lab/financials.gz` contains 675 ticker histories. Existing filters already use much of this material. Check additional XBRL tags, foreign reporting taxonomies, year-to-date bridges and class-correct share counts before counting incremental coverage.

### 3. Refresh recent issuers separately

For 33 charted trading starts since 1 September 2026, five have usable ratios and 28 have none. None match the sibling full 424B4 cache or the corporate manifest within the chart window. Refresh SEC submissions by CIK. Check for mergers, predecessor tickers, amended registrations and consolidated shares before choosing a source. The local `us-ipos-html/.research/ipo-docs/` cache contains targeted recent filings. For example, AGLT involves an operating business and a former shell, and FDVS previously traded as CCHH. Trading starts are not always IPOs.

### 4. Reconcile market value and prices

310 plotted listings lack a usable share basis in the window. 236 of those have a full prospectus. Reconcile actual post-offer ordinary shares against SEC disclosures, Ritter shares, subsequent dated balance sheets and splits. Shares sold, institutional holdings, float and weighted-average EPS denominators are different quantities.

| Source | Measured local coverage | Use |
|---|---|---|
| `data/ipo_workbook/2026-12-15/` | 703 tickers, 406,727 rows to Dec 14 | IBKR closes, 632 charted listing-date matches |
| `data/ipo_workbook/repository_daily.parquet` | 770 tickers, 456,894 rows to Dec 11 | Cross-check closes and gaps |
| `data/ipo_refresh/2026-12-15/` | 784 tickers, 439,250 rows to Dec 15 | Alternate daily prices, 353 split records for 212 tickers and 546 dividend records for 71 |
| `data/ipo_refresh/profiles.parquet` | 5,685 tickers with 4,609 non-null last-split fields | Identity and corporate action checks |
| `finance_models/united_states/ipos/` | 6,140,046 five-minute observations across 709 tickers. 1,353,892 hourly rows across 189 tickers. Separate six-month and daily panels | Verify entry prices and interrupted trading. Do not stack overlapping panels |
| `data/ibkr_hourly/bars/` | 11,823,434 rows, 6,145 symbols. Only 185 symbols have a bar before 2025 | Additional prices for the broader screener. Earliest bar in 2004 is unrepresentative |
| `data/valuation/prices/` | 218,000 daily rows for 164 tickers, intraday data for 31 | Supplemental validation with limited IPO overlap |

36 of 161 uncharted listings have a ticker and listing-date match in at least one of the four daily and five-minute checks. Confirm issuer, eligibility, regular-session trades and splits before restoring any. A price row does not prove a valid path.

## Other available historical stores

- **EODHD**. [DuckDB inventory](duckdb-inventory.csv) gives table-level ranges. `EODHD_db_codex/data/eodhd.duckdb` reaches 1983 but covers just 245 symbols with income statements and 21 chart ticker matches. `data/shared/fundamentals_12m.duckdb` under the same project has 36,164 income statement rows for 8,694 symbols, matching 599 chart tickers. Its periods start 31 December 2025. The corresponding `12m/eodhd.duckdb` has identical rows for income, balance sheet, cash flow, annual earnings and shares, confirmed by count and EXCEPT ALL. The active-common Parquet exports, raw payloads and sibling fundamentals browser overlap these tables. The sibling browser has 637 US and 1,892 ASX files, including 600 charted ticker/date keys.
- **EODHD date check**. Just 14 of the 359 gaps have a potential USD annual income and revenue record with an explicit filing date through the chart window in either database. These are ticker candidates only, before issuer, staleness and currency review. Dates derived from assumed reporting lags and current highlights are unsuitable for reconstructing listing-day knowledge.
- **Cross-market**. Across readable vintages in `data/market_fundamentals/`, SEC facts cover 397 symbol strings (12 chart matches), Yahoo statements 482 (18 matches), shares 481 (18 matches). The SEC series spans 2024–26 reporting periods and Yahoo statements reach October 2021. Restrict to the correct exchange, verify availability timestamps and deduplicate repeated pulls. The October 12 PIT valuation steps contain 478 symbols. SEC company facts raw cache has 395 files. Yahoo earnings-event dates may include future events.
- **Older US IPO expansion**. `reference/ipo_universe_2010_2021.parquet` has 3,255 records from January 2010 through August 2021, 2,855 non-null accessions, 3,190 PERMNOs, 1,537 post-share fields and 2,034 offer prices. `data/ipo_universe/` contains 2,093 archived prospectuses, 338 name searches and 142 monthly EFTS files. Pair with `reference/ritter/IPO-age.xlsx` and obtain valid price histories, including delistings. The older ticker overlaps do not prove issuer matches.
- **Ownership, insiders and buybacks**. `finance_models/united_states/ipos/13f/` has 548,413 holdings rows and 465 charted listing matches in the ownership summary. Filter on both IPO and disclosure dates. The sibling research folder has 21 quarterly Form 3/4/5 archives, additional 13F extracts, five French portfolio/factor archives, CPI, market returns and Ritter workbooks. Current project caches include outstanding-share frames, SEC buyback frames, annual EPS frames, broker changes and EODHD estimate snapshots. Use filings and publication dates where available. SEC frame labels alone do not establish historical availability.
- **Australian and macro history**. `finance_models/australia/equity_daily_raw.parquet` covers 517 contracts from 2007. Sibling caches include 764 ASX price files from 2010, 4,179 ASIC short files and a single dated US/Australian borrow snapshot. November ASX runs include a broader prior extract with 327 fundamentals symbols and 240 EPS symbols, plus narrower new extracts. Use release dates and reconcile revisions. RBA daily FX has 17,128 observations from 2023. Other context includes sector positioning, option sentiment, volatility scans, and a narrow MU/Hynix extraction. These cannot replace issuer financials.
- **Empty or limited inputs**. The valuation canonical financial panels, monthly company valuations, IPO corporate-actions table and AU risk PIT facts and ratios are empty in this checkout. The IBKR fundamentals probe records a permissions error for one BHP request. That does not establish a universal entitlement failure. Do not count duplicate checkouts, backup files or generated reports as new observations.

## Files and scope

[IPO gap matrix](ipo-gaps.csv) uses one row per tracker listing. A blank first_ratio means none during the available chart window. Metric flags are independent. all4_same_session requires simultaneous availability. Manifest row counts are counts of records, not unique usable facts. coverage_rows uses the source status ok. *_on_listing means a ticker/date row exists. Annual symbol columns count vendor records by ticker, not issuer-confirmed matches. final is the SEC accession and should be imported as text to preserve leading zeros. annual_text_candidate was tested only for charted gaps with a full final text. window_end is capped at 120 sessions and the calendar cutoff. Non-charted listings have no window.

[Parquet inventory](parquet-inventory.csv) covers 151 selected panels and file groups, including empty schemas and selected recent runs. Ranges are raw extrema. Date fields may be vendor period ends, scheduled events or erroneous. Symbol overlap is a discovery aid only. Pooled scans across vintages count distinct symbol strings and do not imply independent observations. The inventory excludes backup copies, some run partitions, transient logs and nonfinancial artifacts. The SEC unmatched_issuers file and some early SEC runs have no readable data columns. The scan did not validate every individual filing or download remote data.
