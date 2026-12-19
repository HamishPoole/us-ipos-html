# IPO feature guide

The numbers match [the 100 recommendations](IPO-feature-recommendations.xlsx). The final column explains what each implementation covers and where it depends on manual review.

Choose **Analysis** on Company Research, Strategy Lab or Backtesting. All three include Workspace. Open **Screen, save and compare** for the Ritter universe, watchlists, minimum sample and factor filters. For a worked example, choose **Distribution** in Strategy Lab, drag over the return bins and open **Cohort comparison**. Use **Backtesting** to simulate the current screen. A pinned comparison is separate from the active screen.

| # | Feature | Location | Coverage |
| --- | --- | --- | --- |
| 1 | Historical replay | Shared controls | Dated observations only. Identity, classifications, ranks and listing attributes retain snapshot revisions. |
| 2 | Shared cohort across tabs | Shared controls | Use across tabs filters listings. Precomputed report headlines remain fixed. |
| 3 | Saved screens | Shared controls | Save screen stores the current URL locally. Open saved screens in Workspace. |
| 4 | Shareable research links | Shared controls | Copy link freezes the date and any active watchlist members. Local notes and settlement overrides stay private. |
| 5 | Cohort comparison | Strategy · Cohort comparison | Pin a selection, change filters and compare. Returns use the current holding rules. |
| 6 | Selection from charts | Strategy · Distribution | Drag across histogram rows or select heatmap cells. |
| 7 | Personal watchlists | Workspace | Browser storage only. |
| 8 | Research journal | Workspace | Local entries link to a dated screen. Outcome visibility is unrestricted. |
| 9 | Analysis export | Workspace | Export from each analysis. Includes displayed tables and filtered factors. |
| 10 | Snapshot comparison | Workspace | Selected fields and changes in cohort membership. |
| 11 | Unified issuer page | Company · Profile | Price, offering and manager history with links to other issuer analyses. |
| 12 | Event timeline | Company · Profile | Markers use the next available close. |
| 13 | Matched peer basket | Company · Profile | Same industry with age, cap and listing year distance. |
| 14 | Peer percentile profile | Company · Profile | Percentiles use up to ten peers. |
| 15 | Predecessor and successor history | Company · Filing history | Current CIK, former names and filings. Manually record verified successor links. |
| 16 | Capital structure diagram | Company · Prospectus | Enter class counts and votes. Assumes equal economics. |
| 17 | Founder retention | Company · Prospectus | Enter founder shares before and after. |
| 18 | Customer dependence | Company · Prospectus | Enter revenue and customer amounts from filings. |
| 19 | Geographic exposure | Company · Prospectus | Enter a region and revenue. Entity details use latest SEC profile. |
| 20 | Prospectus evidence viewer | Company · Prospectus | Excerpts are automated matches. Inspect the linked original. |
| 21 | Upcoming IPO calendar | Company · IPO calendar | Latest cached Nasdaq calendar only. Dates can change. |
| 22 | Filing-to-listing funnel | Company · IPO calendar | Name-based counts and approximate ticker matches. Incomplete stages. |
| 23 | Withdrawal and refiling history | Company · IPO calendar | Exact issuer name matches only. |
| 24 | Amendment comparison | Company · Prospectus | First matching passages and cover changes, partial text coverage. |
| 25 | Bookbuilding timeline | Company · Prospectus | Available range and count observations. |
| 26 | Primary versus secondary proceeds | Company · Prospectus | Cover-derived primary counts where matched. Gross proceeds before fees. |
| 27 | Use of proceeds | Company · Prospectus | Enter amounts by category from the original filing. |
| 28 | Overallotment exercise | Company · Prospectus | Enter verified exercise quantity. Maximum extracted where available. |
| 29 | Tradable float at listing | Company · Prospectus | Enter verified tradable shares. Offered shares shown separately. |
| 30 | Dilution waterfall | Company · Prospectus | Enter incremental counts, including zeros for absent instruments. |
| 31 | Entry-delay heatmap | Strategy · Entry & exit | Common sample within each holding period by default. |
| 32 | Entry and exit surface | Strategy · Entry & exit | Choose Median excess. |
| 33 | Return distribution explorer | Strategy · Distribution | Absolute returns, excluding incomplete windows. |
| 34 | Best and worst excursions | Strategy · Price paths | Observed closes through first gap. |
| 35 | Time underwater | Strategy · Price paths | Longest run of closes below a prior peak. |
| 36 | Drawdown recovery curves | Strategy · Price paths | First decline per IPO with right censoring. |
| 37 | Milestone probabilities | Strategy · Distribution | Incomplete and neither are separate outcomes. |
| 38 | Price path clustering | Strategy · Price paths | Up to three clusters of complete paths. |
| 39 | Overnight versus intraday returns | Strategy · Price paths | Requires opens for each observed session. |
| 40 | Liquidity deterioration | Strategy · Price paths | Volume from bars. Enter spread quotes manually. |
| 41 | Ownership reconciliation | Company · Ownership audit | Implied denominator from rounded ownership ratios. |
| 42 | Manager family consolidation | Company · Ownership audit | Reviewed Vanguard and BlackRock identifiers only. |
| 43 | Persistent accumulation | Company · Ownership audit | Three or more consecutive increases. |
| 44 | Position change decomposition | Company · Ownership audit | Continuing positions with implied price and share changes. |
| 45 | Ownership churn | Company · Ownership audit | One minus overlap in share weights. |
| 46 | Anchor investor tracking | Company · Ownership audit | Verify named investors manually against manager reports. No inferred allocation. |
| 47 | Manager crowding network | Company · Ownership audit | Pair table for up to twelve holders, ranked by Jaccard similarity. |
| 48 | Manager style drift | Company · Ownership audit | Two adjacent issuer observations within the IPO universe. |
| 49 | New position materiality | Company · Ownership audit | New weights relative to historical median entries. |
| 50 | Delayed disclosure audit | Company · Ownership audit | Late filing comparison available at the current cutoff. |
| 51 | Insider transaction feed | Company · Insiders | Available non-derivative Form 4 records only. |
| 52 | Clustered insider buying | Company · Insiders | Distinct reported names within a configurable filing window. |
| 53 | Role-specific insider outcomes | Company · Insiders | Transaction-weighted returns. |
| 54 | Trading plan disclosures | Company · Insiders | Unchecked or missing boxes remain unconfirmed. |
| 55 | Insider sale intensity | Company · Insiders | Prior holdings estimated. Supply public float manually. |
| 56 | Lock-up supply calendar | Company · Share supply | Scheduled dates from covered filings. Enter eligible shares. |
| 57 | Early release conditions | Company · Share supply | Price scenario and extracted clauses. Verify non-price conditions manually. |
| 58 | Follow-on offering analysis | Company · Share supply | Enter a comparison price. Filing date is a proxy for the event. |
| 59 | Resale registration monitor | Company · Share supply | Filing links and excerpts. Manually record verified shares and holders. |
| 60 | Large shareholder filings | Company · Filing history | Form filter plus manually verified stake and intent history. |
| 61 | Cash runway | Company · Financial quality | Latest cash against negative annual operating cash flow. |
| 62 | Revenue acceleration | Company · Financial quality | Requires three years available by listing. |
| 63 | Gross margin trend | Company · Financial quality | Up to three pre-listing years. |
| 64 | Earnings quality | Company · Financial quality | Income less operating cash flow. |
| 65 | Stock compensation burden | Company · Financial quality | Reported compensation relative to sales and operating expenses. |
| 66 | Debt maturity schedule | Company · Financial quality | Reported maturities and cash with optional proceeds input. |
| 67 | Comparable valuation premium | Company · Profile | Previous close and prior filings for already listed tracker peers, plus a separate IPO-price comparison. |
| 68 | First public earnings analysis | Company · Financial quality | 8-K Item 2.02 and subsequent returns. No analyst surprise feed. |
| 69 | Post-IPO guidance revisions | Company · Financial quality | Enter comparable guidance ranges manually. |
| 70 | Progress to profitability | Company · Financial quality | First observed profitable quarter and subsequent profitability share. |
| 71 | Matched benchmark selector | Shared controls | S&P 500, IWM or sector ETF. Price returns. |
| 72 | IPO index builder | Strategy · IPO index | Daily rebalancing. Missing pairs excluded. |
| 73 | Vintage return calendar | Strategy · IPO index | Listing and calendar months. |
| 74 | Market sensitivity | Strategy · Market context | Complete daily pairs required. |
| 75 | Interest-rate regimes | Strategy · Market context | Trailing 63-session yield change. |
| 76 | Volatility regimes | Strategy · Market context | Prior-session VIX. |
| 77 | Industry issuance pressure | Strategy · Market context | Prior 21 sessions against prior-year monthly proceeds. |
| 78 | Syndicate relationships | Strategy · Industry & banks | Recurring extracted pairs. Filter by sector. |
| 79 | Underwriter ranking stability | Strategy · Industry & banks | Ranks by lead and listing year, subject to sample floor. |
| 80 | IPO window reopening | Strategy · Market context | Twenty-session gap inside the observed universe. |
| 81 | Walk-forward validation | Strategy · Validation | Frozen annual median split. Current snapshot screens can introduce hindsight. |
| 82 | Issuer-clustered confidence intervals | Strategy · Validation | Fixed positive-demand ownership study. Whole issuer resampling. |
| 83 | Calendar-block bootstrap | Strategy · Validation | Circular two-quarter blocks in the same study. |
| 84 | Multiple-testing adjustment | Strategy · Regression | BH correction within displayed factor family only. |
| 85 | Minimum evidence controls | Strategy · Validation | Issuer, quarter and observation floors on the repeated study. Other views use specific sample rules. |
| 86 | Factor interaction explorer | Strategy · Factor interactions | Median splits with approximate independent-observation intervals. |
| 87 | Multivariable regression | Strategy · Regression | OLS controls include age, log size, sector and year. |
| 88 | Factor redundancy matrix | Strategy · Regression | Pairwise rank correlations. |
| 89 | Outlier influence report | Strategy · Validation | Leave-one-out means and trimmed tails. |
| 90 | Missing-data bias report | Strategy · Regression | Factor coverage, observed returns and ages. |
| 91 | Portfolio simulator | Backtesting · Simulation | Apply a screen and open Backtesting. Hypothetical whole-share closes. |
| 92 | Position sizing comparison | Backtesting · Simulation | Sizing uses the same candidates. Availability and cash can change executions. |
| 93 | Trading cost sensitivity | Backtesting · Simulation | Zero, base and double costs. |
| 94 | Liquidity capacity analysis | Backtesting · Simulation | Prior daily volume cap. Enforcement excludes listing day. |
| 95 | Overlapping exposure report | Backtesting · Risk & attribution | Daily concentration and open dollars by vintage. |
| 96 | Delisting outcome ledger | Backtesting · Positions | Enter terminal proceeds manually. Missing quotes retain flagged last marks. |
| 97 | Portfolio attribution | Backtesting · Risk & attribution | Issuer, sector, year and active rule within one simulation. |
| 98 | Risk contribution | Backtesting · Risk & attribution | Covariance shares and contribution to worst dollar decline. |
| 99 | Paper portfolio tracking | Backtesting · Paper portfolios | Local static shares. Revisit after refresh to append valuations. |
| 100 | Watchlist alerts | Workspace | Browser alerts on page load relative to saved baseline. No background delivery. |
