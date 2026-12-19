import initSqlJs from "sql.js";
import wasm from "sql.js/dist/sql-wasm-browser.wasm?url";
import { metrics, type Stock } from "./screen-model";

const text = ["ticker", "market", "name", "sector", "day", "balance", "fy"];
const columns = [...text, "peak", ...Object.keys(metrics)];
const key = (market: unknown, ticker: unknown) =>
  JSON.stringify([market, ticker]);
self.onmessage = async ({
  data,
}: {
  data: { stocks: Stock[]; sql: string };
}) => {
  try {
    const { stocks, sql } = data;
    const source = /^where\b/i.test(sql) ? "SELECT * FROM stocks " + sql : sql;
    if (!/^(select|with)\b/i.test(source))
      throw Error("Start with SELECT, WITH or WHERE.");
    const SQL = await initSqlJs({ locateFile: () => wasm });
    const db = new SQL.Database();
    const index = new Map<string, Stock>();
    db.run(
      "CREATE TABLE stocks (" +
        columns
          .map((c) => '"' + c + '" ' + (text.includes(c) ? "TEXT" : "REAL"))
          .join(",") +
        ");",
    );
    const insert = db.prepare(
      "INSERT INTO stocks VALUES (" + columns.map(() => "?").join(",") + ")",
    );
    db.run("BEGIN");
    for (const s of stocks) {
      index.set(key(s.market, s.ticker), s);
      insert.run(columns.map((c) => s[c as keyof Stock] ?? null));
    }
    insert.free();
    db.run("COMMIT; PRAGMA query_only=ON;");
    let count = 0;
    const result: Stock[] = [];
    let fields: string[] = [];
    const seen = new Set<string>();
    for (const statement of db.iterateStatements(source)) {
      if (++count > 1) throw Error("Run one statement at a time.");
      const names = statement.getColumnNames();
      if (!names.includes("market") || !names.includes("ticker"))
        throw Error(
          "Include market and ticker in SELECT so each result identifies a stock.",
        );
      if (new Set(names.map((n) => n.toLowerCase())).size !== names.length)
        throw Error("Use a unique alias for each column.");
      fields = names.filter((n) => !columns.includes(n));
      if (
        fields.some(
          (n) => !/^\w{1,48}$/.test(n) || columns.includes(n.toLowerCase()),
        )
      )
        throw Error(
          "Give calculated fields unique AS aliases using letters, numbers and underscores.",
        );
      while (statement.step()) {
        const values = statement.get();
        const id = key(
          values[names.indexOf("market")],
          values[names.indexOf("ticker")],
        );
        const s = index.get(id);
        if (!s || seen.has(id))
          throw Error("Return at most one row per original market and ticker.");
        seen.add(id);
        const row = { ...s };
        names.forEach((n, i) => {
          const v = values[i];
          if (columns.includes(n)) {
            if (v !== (s[n as keyof Stock] ?? null))
              throw Error(
                "Use a new AS alias for calculated fields instead of replacing " +
                  n +
                  ".",
              );
          } else if (v !== null) {
            if (typeof v !== "number" || !Number.isFinite(v))
              throw Error(
                "Calculated field " +
                  n +
                  " must return a finite number or NULL.",
              );
            row[`sql:${n}`] = v;
          }
        });
        result.push(row);
      }
    }
    db.close();
    self.postMessage({ fields, result });
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) });
  }
};
