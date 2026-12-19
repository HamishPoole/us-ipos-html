const active: string[] | null = JSON.parse(
  localStorage.getItem("ipo:active") || "null",
);
const selection = active && new Set(active);
export const included = (t: string) => !selection || selection.has(t);
if (selection) {
  const banner = document.createElement("div");
  banner.className = "filters";
  banner.innerHTML = `<span>Shared screen · ${selection.size} IPOs · filters listings, research and new analyses. Headline reports use their full cohorts.</span><button class="theme">Clear screen</button>`;
  banner.querySelector("button")!.onclick = () => {
    localStorage.removeItem("ipo:active");
    location.reload();
  };
  document.querySelector(".nav")!.after(banner);
}
