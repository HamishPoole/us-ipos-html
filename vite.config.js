export default {
  plugins: [
    {
      name: "compact-report-json",
      generateBundle(_, bundle) {
        for (const asset of Object.values(bundle)) {
          if (asset.type === "asset" && asset.fileName.endsWith(".json")) {
            const report = JSON.parse(
              Buffer.from(asset.source).toString("utf8"),
            );
            // Keep repeated sector names beside the other GICS fields for gzip.
            for (const rows of [report.rows, report.table]) {
              if (Array.isArray(rows))
                for (const row of rows) {
                  if (row?.gics != null && Object.hasOwn(row, "sec")) {
                    const sector = row.sec;
                    delete row.sec;
                    row.sec = sector;
                  }
                }
            }
            asset.source = JSON.stringify(report);
          }
        }
      },
    },
  ],
  base: "./",
  worker: {
    rollupOptions: {
      output: {
        entryFileNames: "lab/[name]-[hash].js",
        assetFileNames: "lab/[name]-[hash][extname]",
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        chunkFileNames: (chunk) =>
          chunk.name === "path-earnings"
            ? "lab/[name]-[hash].js"
            : "assets/[name]-[hash].js",
        assetFileNames: (asset) =>
          asset.names?.includes("path-earnings.css")
            ? "lab/[name]-[hash][extname]"
            : "assets/[name]-[hash][extname]",
      },
      input: [
        "index.html",
        "successful.html",
        "treemap.html",
        "ownership.html",
        "company.html",
        "data.html",
        "analysts.html",
        "buybacks.html",
        "screener.html",
        "strategy.html",
        "backtesting.html",
        "fundamentals-explorer.html",
      ],
    },
  },
};
