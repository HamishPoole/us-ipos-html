# IPO research guide

Open **IPO research** on any dashboard tab. Start with **All listings** to avoid conditioning on six-month performance. Filters apply within this panel. The selection summary shows successive exclusions, eligible returns and the resulting win rate. In the Factor Explorer, each point uses nearby observations and keeps price ties together. The shaded interval describes sampling variation at each point. Searching many factors can produce chance peaks.

## Where to find the 50 proposals

| Proposals | Controls and analyses |
| --- | --- |
| 1–8 | Select the Ritter screen or operating companies. Open **Filter issuers and offerings** for price, real capitalisation, issuer origin, listing method and independent exclusions. |
| 9–16 | Choose the entry price and horizon. Plot **Offer to close (%)** against six-month returns from the first close. **First day** separates opening and trading gains, reports flat, negative and extreme outcomes, and measures gain retention and recovery. |
| 17–22 | **Price revisions** compares range position, midpoint revisions, first-day gains, changes in shares and annualised volatility. Look up original observations in **Deal data**. |
| 23–27 | Use company age or founding year as a factor. **Ownership & age** groups peers by industry and age, compares founding decades and relates age to valuation and performance. |
| 28–35 | **Company fundamentals** includes real sales thresholds, pre-revenue issuers, earnings and the valuation matrix. Select **LTM** for trailing statements only. Use the explorer for price/sales, operating margin and continuous sales curves. |
| 36–42 | **Ownership & age** compares venture, growth and identified buyout funding, classes and voting rights. **Underwriters** ranks recognised banks and compares spreads by deal size. |
| 43–47 | **Market cycles** covers prior issuance, midpoint demand, underpricing, rolling volume, industry concentration and money left on the table. Use **Deal data** for company amounts. |
| 48–50 | **Long-run returns** shows matched returns, excess, relative wealth and the first-day and subsequent components through five years. Use **First close** for the same start as the S&P 500 price index. |

## Coverage and assumptions

- The Ritter screen is an approximation using known exclusions. Auction and de-SPAC filters can have no observations. A blank sponsor or missing vote evidence leaves the relationship unknown. The first recognised bank can differ from the lead bookrunner.
- Price ranges use the earliest available qualifying amendment. Inspect the SEC accession numbers before relying on an extracted term. Post-offer market cap uses Ritter shares or an explicit SEC post-offer count for a single-class issuer. Optional overallotments are excluded from the SEC count.
- Gain retained is the cumulative offer return divided by the positive first-day return. Values can exceed 100% or fall below zero. The recovery median covers observed recoveries only. Missing prices, corporate actions and incomplete histories affect the available samples.
- Heat and average underpricing use IPO-count weights over the three preceding calendar months. A missing month leaves the result unavailable. Market returns exclude dividends. The later cohort is a descriptive check, with less history at longer horizons.
- Maintain verified listing-specific sponsor and listing-method corrections in `data/listing-evidence.json`, keyed by ticker and ISO listing date. Run `make refresh` to apply them. The raw filings and reference caches stay outside the static build.
