export async function json<T>(url: string, compressed = false): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url);
  if (!compressed) return r.json();
  const bytes = await r.arrayBuffer();
  if (new Uint8Array(bytes)[0] !== 31)
    return JSON.parse(new TextDecoder().decode(bytes));
  return new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
  ).json();
}
