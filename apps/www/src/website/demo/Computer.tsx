import { Button } from "@rakazo/ui-web/components/ui/button";
import { useEffect, useRef, useState } from "react";
import { people } from "../copy";
import { Avatar, Icon } from "./Identity";
import type { DemoState } from "./playback";
import { Step } from "./playback";
import "./computer.css";

const desktop = {
  it: {
    take: "Prendi il controllo",
    release: "Rilascia il controllo",
    viewing: "Schermo simulato",
    controlling: "Controlli tu",
    all: "Tutte le voci",
    filter: "Filtra le voci",
    check: "Da verificare",
    options: "Opzioni disponibili",
    shipping: "Trasporto extra",
    message: "Per il preventivo P-073 possiamo pagare a 45 giorni?",
    units: "Pezzi",
    actions: {
      invoices: ["Registra le due corrette", "Salva tre bozze"],
      orders: ["Bozza con due spedizioni", "Bozza con una spedizione"],
      quotes: ["Salva il preventivo in bozza"],
      customer: ["Salva la risposta in bozza"],
    },
  },
  en: {
    take: "Take control",
    release: "Release control",
    viewing: "Simulated screen",
    controlling: "You have control",
    all: "All entries",
    filter: "Filter entries",
    check: "For review",
    options: "Available options",
    shipping: "Extra freight",
    message: "Could we pay in 45 days for quote P-073?",
    units: "Units",
    actions: {
      invoices: ["Post two matching invoices", "Save three drafts"],
      orders: ["Draft two shipments", "Draft one shipment"],
      quotes: ["Save draft quote"],
      customer: ["Save draft reply"],
    },
  },
} as const;

function DocumentPreview({ demo, row }: { demo: DemoState; row: number }) {
  const { scene, language, play, copy } = demo;
  const ui = desktop[language];
  const [name, first, second] = scene.rows[row]!;
  const complete = play.step === Step.Done;
  return (
    <section className="document">
      <span>
        <Icon name="sheet" />
        {scene.title}
      </span>
      <h4>{scene.kind === "invoices" ? name : scene.reference}</h4>
      {scene.kind === "customer" && !complete && <p>{ui.message}</p>}
      <dl>
        <div>
          <dt>{copy.product}</dt>
          <dd>SV-750</dd>
        </div>
        {scene.kind !== "orders" && (
          <div>
            <dt>{ui.units}</dt>
            <dd>{scene.kind === "invoices" ? [2, 3, 8][row] : 12}</dd>
          </div>
        )}
        {scene.kind !== "invoices" && (
          <div>
            <dt>{scene.columns[0]}</dt>
            <dd>{name}</dd>
          </div>
        )}
        <div>
          <dt>{scene.columns[1]}</dt>
          <dd>{first}</dd>
        </div>
        {scene.kind === "invoices" && row === 2 && (
          <div>
            <dt>{ui.shipping}</dt>
            <dd>{language === "it" ? "180 €" : "€180"}</dd>
          </div>
        )}
        <div>
          <dt>{scene.columns[2]}</dt>
          <dd>{second}</dd>
        </div>
      </dl>
      {complete && (
        <p>
          {scene.kind === "customer" && <strong>{copy.ready} </strong>}
          {scene.results[play.choice]}
        </p>
      )}
    </section>
  );
}

function Desktop({
  demo,
  expanded = false,
  control = false,
}: {
  demo: DemoState;
  expanded?: boolean;
  control?: boolean;
}) {
  const { play, scene, copy, language } = demo;
  const { step, choice } = play;
  const ui = desktop[language];
  const [selected, setSelected] = useState<number>();
  const [filtered, setFiltered] = useState(false);
  const complete = step === Step.Done;
  const posted = complete && scene.kind === "invoices";
  const byRow = scene.kind === "quotes" || scene.kind === "customer";
  const current = complete
    ? scene.outcomes[choice]
    : step >= Step.Check
      ? scene.review
      : copy.pending;
  const focus = selected ?? (complete && byRow ? choice + 1 : 2);
  return (
    <div className="desktop">
      <div className="window">
        {expanded && (
          <div className="address" aria-hidden="true">
            <Icon name="web" />
            <span>assevia24.test</span>
            <span>/</span>
            {scene.window}
          </div>
        )}
        <div className="ledger">
          <div className="ledger-body">
            <div className="catalog">
              <div>
                <span>{copy.product}</span>
                <strong>SV-750</strong>
                <small>750 W · 230 V</small>
              </div>
              <div className="motor" role="img" aria-label={`${copy.product} SV-750`} />
            </div>
            <div className="ledger-header">
              <strong>{scene.window}</strong>
              {control ? (
                <select
                  aria-label={ui.filter}
                  value={filtered ? "review" : "all"}
                  onChange={(event) => {
                    setFiltered(event.currentTarget.value === "review");
                    setSelected(undefined);
                  }}
                >
                  <option value="all">{ui.all}</option>
                  <option value="review">{byRow ? ui.options : ui.check}</option>
                </select>
              ) : (
                <span>{scene.reference}</span>
              )}
            </div>
            {complete && scene.kind === "customer" && !expanded ? (
              <p className="letter">{scene.results[choice]}</p>
            ) : (
              <table aria-label={scene.title}>
                <thead>
                  <tr>
                    {scene.columns.map((column, i) => (
                      <th key={column} scope="col">
                        {posted && i === 1 ? copy.state : column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {scene.rows.map(([item, amount, result], i) => {
                    if (filtered && (byRow ? i === 0 : i !== 2)) return null;
                    const state = choice ? copy.draft : i === 2 ? copy.review : copy.posted;
                    const highlight = complete && byRow ? choice + 1 : 2;
                    return (
                      <tr
                        key={item}
                        data-focus={expanded ? focus === i : step >= Step.Check && i === highlight}
                      >
                        <th scope="row">
                          {control ? (
                            <button
                              type="button"
                              aria-pressed={i === focus}
                              onClick={() => setSelected(i)}
                            >
                              {item}
                            </button>
                          ) : (
                            item
                          )}
                        </th>
                        <td>{posted ? state : amount}</td>
                        <td>{result}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <div className="file-status" key={current}>
              <Icon name={complete ? "done" : step >= Step.Check ? "wait" : "clock"} />
              {step === Step.Draft ? scene.title : current}
            </div>
          </div>
          {expanded && <DocumentPreview demo={demo} row={focus} />}
        </div>
        {control && step === Step.Decide && (
          <div className="desk-actions">
            {ui.actions[scene.kind].map((label, index) => (
              <Button
                key={label}
                size="lg"
                variant={index ? "outline" : "default"}
                disabled={byRow && focus === 0}
                onClick={() => {
                  setFiltered(false);
                  setSelected(undefined);
                  demo.choose(byRow ? (focus === 1 ? 0 : 1) : index === 0 ? 0 : 1, "computer");
                }}
              >
                {label}
              </Button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function Computer({ demo, agent }: { demo: DemoState; agent: 0 | 1 | 2 }) {
  const { copy, language } = demo;
  const ui = desktop[language];
  const viewer = useRef<HTMLDialogElement>(null);
  const [control, setControl] = useState(false);
  useEffect(() => {
    if (demo.viewing) viewer.current?.showModal();
  }, [demo.viewing]);
  return (
    <section className="screen">
      <h3>
        <Icon name="computer" />
        {copy.computer}
        <span>
          <Avatar id={agent} size={19} />
          {people[agent].name}
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-haspopup="dialog"
          onClick={demo.openComputer}
          aria-label={copy.expand}
        >
          <Icon name="expand" />
        </Button>
      </h3>
      <Desktop demo={demo} />
      <dialog
        ref={viewer}
        aria-label={copy.computer}
        aria-describedby="screen-mode"
        closedby="any"
        onClose={() => {
          setControl(false);
          demo.closeComputer();
        }}
      >
        <div className="viewer">
          <div className="viewer-heading">
            <Avatar id={agent} />
            <div>
              <strong>{people[agent].name}</strong>
              <span id="screen-mode" role="status">
                {control ? ui.controlling : ui.viewing}
              </span>
            </div>
            <Button
              size="lg"
              variant={control ? "default" : "outline"}
              onClick={() => setControl(!control)}
            >
              <Icon name="pointer" />
              {control ? ui.release : ui.take}
            </Button>
            <Button
              size="icon-lg"
              variant="ghost"
              aria-label={copy.close}
              onClick={() => viewer.current?.close()}
            >
              <Icon name="close" />
            </Button>
          </div>
          {demo.viewing && <Desktop key={String(control)} demo={demo} expanded control={control} />}
        </div>
      </dialog>
    </section>
  );
}
