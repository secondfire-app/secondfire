// Served only by the loopback login fixture or fulfilled directly by Playwright.
export const site = "https://login.example.test";
export const company = "Officina Luna";
export const sections = ["Vendite", "Magazzino", "Posta"].map((label, i) => ({
  id: label,
  label,
  ref: `e${i + 1}`,
}));
export const subject = "Richiesta preventivo";
const records = [
  "Fattura V-01 · 120 EUR",
  "Ordine A-02 · 40 EUR",
  `<article><h3>${subject}</h3><p>cliente@example.test</p><p>Vorrei un preventivo per due lampade.</p></article>`,
];
export const office = `<!doctype html><meta charset="utf-8"><title>${company}</title>
<style>header{position:fixed;top:0;background:white;z-index:1}a{display:inline-block;padding:10px}section{height:100vh;padding-top:40vh}</style>
<main data-secondfire-company="${company}"><header><h1>${company}</h1><nav>
${sections.map(({ id, label }, i) => `<a href="#${id}" role="${["menuitem", "tab", "link"][i]}">${label}</a>`).join("")}
</nav></header>
${sections.map(({ id, label }, i) => `<section id="${id}"><h2>${label}</h2>${records[i]}</section>`).join("")}
</main><script>window.clicks=0;document.addEventListener("click",()=>window.clicks++)</script>`;
