import { all, one, setFace, show, t } from "./view";

const answers = new Map<number, number>();
const board = one(".tasks > div");
const rows = all(".task", board);
const completed = one(".done > div");
const initial = all("button", completed);
const headline = one(".deskcontent h3");
const greeting = one("span", headline).textContent;
const quote = one(".bars");
const total = one("b", quote).textContent;
const discount = one("em", quote).textContent;
const draft = one(".draft p");
const draftText = draft.textContent;
const draftButton = one(".draft [data-ok]");
const draftLabel = draftButton.textContent;

export function pending() {
  return rows.map((_, index) => index).filter((index) => !answers.has(index));
}

export function agentFor(index: number) {
  return Number(rows[index].dataset.agent);
}

function result(index: number, choice: number) {
  const template = one<HTMLTemplateElement>(`#case-${index}`);
  return one(`[data-answer="${choice}"]`, template.content);
}

function updateBoard() {
  const open = pending();
  for (const counter of all("[data-num]")) counter.textContent = String(open.length);
  for (const counter of all("[data-finished]"))
    counter.textContent = String(initial.length + answers.size);
  one("[data-short]").textContent = String(Math.min(2, open.length));
  board.replaceChildren(...open.map((index) => rows[index]));
  for (const item of all("[data-ask]"))
    item.hidden = !open.slice(0, 2).includes(Number(item.dataset.ask));
  one(".asks > button").hidden = one(".endtasks").hidden = open.length > 0;
  const latest = Array.from(answers)
    .reverse()
    .slice(0, 3)
    .map(([index, choice]) => {
      const row = initial[0].cloneNode(true) as HTMLButtonElement;
      row.dataset.case = String(index);
      setFace(row, agentFor(index));
      one("b", row).textContent = one("b", result(index, choice)).textContent;
      one("small", row).textContent = rows[index].dataset.code!;
      return row;
    });
  completed.replaceChildren(...latest, ...initial.slice(0, initial.length - latest.length));

  const invoice = answers.get(0);
  one("span", headline).textContent =
    invoice === undefined
      ? greeting
      : invoice === 0
        ? headline.dataset.draft!
        : headline.dataset.checked!;
  const extra = answers.get(1) === 0;
  one("b", quote).textContent = extra ? quote.dataset.total! : total;
  one("em", quote).textContent = extra ? quote.dataset.discount! : discount;
  const payment = answers.get(3);
  draft.textContent = payment === undefined ? draftText : one("p", result(3, payment)).textContent;
  draftButton.textContent = payment === undefined ? draftLabel : draftButton.dataset.view!;
}

export function openCase(index: number) {
  if (!rows[index]) return;
  show(`case-${index}`);
  const choice = answers.get(index);
  if (choice === undefined) return;
  const title = one("#modal-heading");
  title.textContent = title.dataset.result!;
  one("[data-options]").hidden = true;
  one(`[data-answer="${choice}"]`).hidden = false;
  const actions = one("[data-result-actions]");
  actions.hidden = false;
  const next = pending()[0];
  const button = one("[data-next]", actions);
  button.hidden = next === undefined;
  if (next !== undefined) button.dataset.case = String(next);
  one("[data-about=reset]", actions).hidden = next !== undefined;
}

export function decide(index: number, choice?: number) {
  if (choice === undefined) answers.delete(index);
  else if (!answers.has(index)) answers.set(index, choice);
  updateBoard();
  openCase(index);
}

export function resetQueue() {
  answers.clear();
  updateBoard();
  one(".pan").scrollLeft = one(".desk").scrollTop = 0;
}

export function search() {
  show("search");
  const field = one<HTMLInputElement>(".find input");
  const options = all(".found button");
  for (const option of options) {
    if (answers.has(Number(option.dataset.case)))
      one("[data-state]", option).textContent = t("Verificata", "Reviewed");
  }
  field.addEventListener("input", () => {
    const query = field.value.toLocaleLowerCase().trim();
    for (const option of options)
      option.hidden = !option.textContent?.toLocaleLowerCase().includes(query);
    one(".found p").hidden = options.some((option) => !option.hidden);
  });
  field.focus({ preventScroll: true });
}
