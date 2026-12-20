import { people } from "../copy";
import { agentFor, pending } from "./queue";
import { all, modal, one, reducedMotion, setFace, t } from "./view";

interface Note {
  label: string;
  value: string;
  task: number;
  code: string;
  agent: number;
  name: string;
  text: string;
}
const notes: Note[] = JSON.parse(one(".map").dataset.sources!);
const related = [
  [2, 1, 6],
  [1, 2, 6],
  [3, 4, 1],
  [4, 3, 1],
  [5, 6, 0],
  [6, 5, 0],
  [0, 5, 6],
];
const hub = one(".hub");
const scenes = all("#principale > section, #piede");
const short = [
  one(".brief").textContent!,
  t("Uno sconto da confermare", "A discount to approve"),
  t("Consegna in due lotti", "Split the delivery"),
  t("Pagamento a 45 giorni", "45-day payment terms"),
  t("Invito al commercialista", "Invite the accountant"),
  t("Controllo scorte del lunedì", "Monday stock check"),
];
let source = 2;
let zone = "inizio";
let manual = false;

export function currentTask() {
  if (zone === "memoria") return notes[source].task;
  if (zone === "funzioni" || zone === "domande") return;
  if (zone === "ada" || zone === "novita") return 0;
  return pending()[0];
}

export function updateStatus() {
  const remaining = pending();
  const next = remaining[0] ?? 0;
  let agent = agentFor(next);
  let caption = remaining.length ? short[next] : t("Tutto verificato", "All caught up");
  const hint = zone === "funzioni";
  let busy = remaining.length === 0;
  if (["memoria", "ada", "funzioni", "novita"].includes(zone)) {
    agent = zone === "memoria" ? notes[source].agent : 0;
    caption = hint
      ? t("Cosa posso affidarti?", "What can I delegate?")
      : zone === "memoria"
        ? t("Controllo delle fonti", "Checking sources")
        : t("Confronto in corso", "Matching invoices");
    busy = !hint;
  }
  if (["prova", "domande", "piede"].includes(zone)) {
    busy = true;
    agent = 0;
    caption = t("Cerco nelle note", "Looking through notes");
  }
  hub.classList.toggle("alert", !busy && !hint);
  hub.classList.toggle("work", busy);
  hub.classList.toggle("ask", hint);
  one(".count", hub).textContent = String(Math.min(zone === "decisioni" ? 2 : 1, remaining.length));
  for (const face of all(".activeface", hub)) setFace(face, agent);
  one(".topaction b", hub).textContent = people[agent].name;
  one(".brief", hub).textContent = caption;
  one(".topaction strong", hub).textContent = hint ? t("Apri", "Open") : t("Verifica", "Review");
  one(".island", hub).setAttribute(
    "aria-label",
    [t("Vista illustrativa", "Illustrative view"), people[agent].name, caption].join(" · "),
  );
}

export function selectSource(index: number, picked = true) {
  source = index;
  manual = picked;
  const item = notes[index];
  const set = related.find((indices) => indices[0] === index)!;
  for (const button of all("[data-source]:not(.fact)")) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.source) === index));
  }
  for (const button of all("[data-actor]")) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.actor) === item.agent));
  }
  all(".fact").forEach((button, i) => {
    const next = set[i];
    button.dataset.source = String(next);
    one("small", button).textContent = notes[next].label;
    one("span", button).textContent = notes[next].value;
  });
  const card = one(".memory-card");
  card.dataset.case = String(item.task);
  setFace(card, item.agent);
  one("b span", card).textContent = `${item.name} · ${item.code}`;
  one(":scope > span", card).textContent = item.text;
  one(".diagram .pointer b").textContent = item.name;
  if (!reducedMotion.matches && zone === "memoria") {
    for (const element of [...all(".fact"), card]) {
      element.animate(
        [
          { opacity: 0, translate: "3px 4px" },
          { opacity: 1, translate: "0 0" },
        ],
        { duration: 480, easing: "ease-out" },
      );
    }
  }
  updateStatus();
}

export function sourceTask(index: number) {
  return notes[index].task;
}

export function selectModel(index: number) {
  const models = all("[data-model]");
  models.forEach((element, i) => {
    element.setAttribute("aria-pressed", String(i === index));
  });
  one(".model-chip .gem").replaceWith(one(".gem", models[index]).cloneNode(true));
  one(".model-chip b").textContent = one("span:not(.gem)", models[index]).textContent;
}

const scene = one(".scene");
const lines: string[][] = JSON.parse(scene.dataset.lines!);
const toggle = one(".scenecontrol");
const duration = 3850;
let slide = 0;
let elapsed = 0;
let playing = !reducedMotion.matches;

export function selectSlide(index: number) {
  slide = index;
  elapsed = 0;
  const [sentence, emphasis, message] = lines[index];
  const end = document.createElement("em");
  end.textContent = emphasis;
  one(".caption span").replaceChildren(`${sentence} `, end);
  one(".screenchat > span").textContent = message;
  one(".filmline").style.width = `${(index / lines.length) * 100}%`;
  if (!reducedMotion.matches && zone === "ada") {
    one(".caption span").animate(
      [
        { opacity: 0.35, filter: "blur(3px)" },
        { opacity: 1, filter: "none" },
      ],
      { duration: 330 },
    );
  }
}

function setPlayback(play: boolean) {
  playing = play;
  scene.classList.toggle("paused", !play);
  toggle.setAttribute("aria-label", play ? toggle.dataset.pause! : toggle.dataset.play!);
}
toggle.addEventListener("click", () => setPlayback(!playing));
reducedMotion.addEventListener("change", () => setPlayback(!reducedMotion.matches));
setPlayback(playing);

let previous = 0;
let swap = 0;
let frame = 0;
const memory = one("#memoria");
function animate(time: number) {
  const delta = Math.min(180, time - previous);
  previous = time;
  const filmVisible = !scene.classList.contains("offstage");
  const mapVisible = !memory.classList.contains("offstage");
  if (!document.hidden && !modal.open && !document.body.classList.contains("menu-on")) {
    if (filmVisible && playing) {
      elapsed += delta;
      if (elapsed >= duration) selectSlide((slide + 1) % lines.length);
      one(".filmline").style.width = `${((slide + elapsed / duration) / lines.length) * 100}%`;
    }
    if (mapVisible && !manual && !reducedMotion.matches && !memory.matches(":focus-within")) {
      swap += delta;
      if (swap >= 5900) {
        swap = 0;
        const index = related.findIndex((row) => row[0] === source);
        selectSource(related[(index + 1) % related.length][0], false);
      }
    }
  }
  frame = mapVisible || filmVisible ? requestAnimationFrame(animate) : 0;
}

const reveal = new IntersectionObserver(
  (entries) => {
    for (const entry of entries)
      if (entry.isIntersecting) {
        entry.target.classList.remove("waiting");
        reveal.unobserve(entry.target);
      }
  },
  { rootMargin: "0px 0px 6% 0px" },
);
for (const element of all(".reveal")) {
  if (!reducedMotion.matches && element.getBoundingClientRect().top > innerHeight)
    element.classList.add("waiting");
  reveal.observe(element);
}
const viewport = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) entry.target.classList.toggle("offstage", !entry.isIntersecting);
    if (
      !frame &&
      (!scene.classList.contains("offstage") || !memory.classList.contains("offstage"))
    ) {
      previous = performance.now();
      frame = requestAnimationFrame(animate);
    }
  },
  { rootMargin: "50px" },
);
for (const element of all("#memoria,.scene,#decisioni,.window,.features,.call"))
  viewport.observe(element);

function updateZone() {
  const section = scenes.find((element) => {
    const rect = element.getBoundingClientRect();
    return rect.top <= innerHeight * 0.44 && rect.bottom > innerHeight * 0.44;
  });
  const id = section?.id || "inizio";
  if (zone === id) return;
  zone = id;
  document.body.dataset.zone = id;
  updateStatus();
}
window.addEventListener("scroll", updateZone, { passive: true });
window.addEventListener("resize", updateZone);
updateZone();
updateStatus();
