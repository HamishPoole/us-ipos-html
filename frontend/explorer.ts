import "../assets/research.css";
const explorer = document.querySelector<HTMLDetailsElement>("#research")!;
explorer.addEventListener("toggle", () => {
  if (explorer.open) void import("./research");
});
