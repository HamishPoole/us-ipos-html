# IPO tracker readability pass: 100 changes

All 100 are implemented. Scope: the tracker page (`index.html`), its shared
styles where they set legibility, and the fundamentals explorer.

## Type, colour and spacing (shared)
1. Muted text (`--ink3`) darkened to meet 4.5:1 contrast on light surfaces.
2. Muted text lightened in dark mode for the same contrast.
3. Chart labels raised from 11px to 12px.
4. Footnotes from 12px muted to 12.5px secondary ink.
5. Description paragraphs capped at about 90 characters a line.
6. The intro paragraph capped at 72 characters a line.
7. Font smoothing and legibility rendering enabled.
8. Section headings from 16px to 17px.
9. Links underlined with an offset so descenders stay clear.
10. Visible focus ring on links, not only buttons and inputs.
11. Smooth scrolling and fades switched off for reduced-motion users.
12. Tooltips at 12.5px with more line height.
13. Plain tooltips wrap at 320px instead of running wide.

## Header and navigation
14. Nav links from 13px to 14px.
15. Nav links get taller tap targets.
16. Current page marked with a 3px underline.
17. "More pages" caret spaced from its label.
18. Build date reads "Updated 17 Dec 2026".
19. Theme button names the mode it switches to ("Dark mode" / "Light mode").
20. Intro sentence bolds the cutoff date and IPO count.
21. Unsuccessful view intro bolds its cutoff too.

## Jump buttons
22. Button titles at 19px.
23. Button subtitles from 12px to 13px.
24. Arrows on the buttons show they move you.
25. Session picker label shortened to "Rank after".
26. Ranking status in secondary ink, not body ink.
27. The explanation above the chart sits on a tinted panel with more padding.
28. Figures sources move to their own line in smaller type.
29. The picked ticker links to its fundamentals explorer.

## Recent IPOs
30. Closed dropdown summary names the newest listing.
31. Card dates read "4 Dec 2026" instead of ISO dates.
32. Cards show the company name, truncated to fit.
33. Card change labelled "since listing close".
34. Card tickers at 15px.
35. Cards show a focus ring.
36. Selected card gets a heavier border.

## Price chart
37. Subtitle shortened to one plain sentence.
38. Vertical axis titled "Change from listing-day close".
39. Horizontal axis title at 12px in secondary ink.
40. Zero line drawn heavier than the grid.
41. Selected IPO's line drawn thicker than the medians.
42. Legend group names ("Medians", "Companies") in small capitals.
43. Middle-50% band labelled "Middle 50% of IPOs".
44. Summary sentence at 13.5px in body ink with room above.
45. "How are these IPOs compared?" help text capped in width.
46. Peer cards' counts in secondary ink at 12.5px.
47. Company toggles at 12.5px.
48. Pinned box's fundamentals link at 13px.
49. "Click to pin" hint in secondary ink.
50. "Fundamentals ›" legend link at 13px with no underline until hover.

## IPO browser
51. Table text from 12.5px to 13px, and the whole table now fits a desktop width (3Y and Since IPO were cut off before).
52. Rows taller (8px padding).
53. Alternate rows lightly shaded.
54. Header separated by a 2px rule.
55. Sticky header casts a faint shadow over scrolled rows.
56. Selected row gets a blue bar on its left edge.
57. Missing values lighter, with a "Not available" tooltip.
58. Offer prices show a dollar sign.
59. A rule separates listing-day columns from the horizon returns.
60. Sort arrows larger and in body ink.
61. IPO count at 13px in secondary ink.
62. A message replaces the empty table when filters match nothing.
63. "Inferred" sector chip explains itself on hover.
64. Shell companies' sector shown muted.
65. Scroll shadows show there are more rows below.
66. Ticker column stays put while scrolling sideways on a phone.
67. Search placeholder lists what can be searched.
68. Filter menus at least 36px tall.

## Summary charts
69. Interval-chart counts read "n=197" in muted ink.
70. Interval-chart dots enlarged to 6px.
71. Interval-chart row labels in body ink.
72. Zero tick label bold.
73. "Best" and "Worst" names bold in each takeaway.
74. Takeaways get more space above.
75. Distribution chart titles its vertical axis "IPOs".
76. Distribution chart subtitle has a fell/rose colour key.
77. Share-above chart labels its latest value at the line's end.
78. Share-above chart's line drawn thicker.
79. Returns-by-horizon subtitle explains the dot and the line.
80. Section intro under "What separated the better IPOs" capped in width.
81. Chart card titles share one size and spacing.

## Headline figures and footnote
82. Figure labels from 12px to 13px.
83. Figure values from 30px to 28px with tighter tracking.
84. Figures card gains a heading.
85. Footnote split into a short list.
86. Footnote list items spaced for scanning.

## Research panel
87. "IPO research" summary at 17px.
88. Research summary underlines on hover.

## Fundamentals explorer
89. First year's figures right-aligned like the rest (was a bug).
90. Alternate rows lightly shaded.
91. Line-item column stays put while scrolling sideways.
92. Sheets show every row with no inner scrollbar.
93. Ratio rows in secondary ink, not italics.
94. A key under the tabs explains hatched and later-filed columns.
95. Dates read "23 Dec 2021" in the intro.
96. Tabs at 13.5px with a visible focus ring.
97. Missing market cap reads "Not available".
98. Section rows shaded to separate statement blocks.
99. Later-filed years keep normal weight, only muted.
100. Numbers use tabular figures throughout the sheets.
