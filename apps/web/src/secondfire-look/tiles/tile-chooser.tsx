import { ph } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { HomeTile, MovableTile, TileSettings } from "@secondfire/core/secondfire-home";
import { moveTile, resetTiles } from "@secondfire/core/secondfire-home";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  FieldLabel,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  Switch,
} from "@secondfire/ui-web";
import type { DragEventHandler, Ref } from "react";
import { useId, useState } from "react";
import { flushSync } from "react-dom";
import { Icon } from "../icons";
import "./tile-chooser.css";

/** Capture both layouts without replacing the chooser or its focused control. */
function changeTile(commit: () => void) {
  if (document.documentElement.dataset.lookMotion !== "on" || !document.startViewTransition) {
    commit();
    return;
  }
  document.startViewTransition(() => flushSync(commit));
}

export function TileChooser({
  settings,
  save,
  order,
  buttonRef,
  filled,
  requests,
}: {
  settings: TileSettings;
  save: (settings: TileSettings) => void;
  order: MovableTile[];
  buttonRef: Ref<HTMLButtonElement>;
  filled: Record<HomeTile, boolean>;
  requests: boolean;
}) {
  const { t } = useLingui();
  const [drag, setDrag] = useState<MovableTile | null>(null);
  const [target, setTarget] = useState<MovableTile | null>(null);
  const [announcement, announce] = useState("");
  const names: Record<HomeTile, string> = {
    working: t`At work now`,
    finished: t`Last finished chats`,
    automations: t`Today's automations`,
    computers: t`At the computer`,
    day: t({ message: "The day", context: "tile on Home" }),
  };

  function stopDragging() {
    setDrag(null);
    setTarget(null);
  }

  function choice(tile: HomeTile) {
    return {
      name: names[tile],
      checked: settings.show?.[tile] !== false,
      empty: !filled[tile],
      onChange: (checked: boolean) =>
        changeTile(() => save({ ...settings, show: { ...settings.show, [tile]: checked } })),
    };
  }

  function move(tile: MovableTile, onto: MovableTile) {
    const position = order.indexOf(onto) + 1;
    save(moveTile(settings, tile, onto));
    announce(t`${ph({ tile: names[tile] })}, position ${ph({ position })}`);
    stopDragging();
  }

  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) stopDragging();
      }}
    >
      <PopoverTrigger ref={buttonRef} className="look-button look-customize" data-tone="page">
        <Icon name="sliders" size={16} />
        <Trans context="choose the tiles on Home">Customize</Trans>
      </PopoverTrigger>
      <PopoverContent className="look-menu look-tiles-menu" align="end" sideOffset={6}>
        <div>
          <PopoverTitle>
            <Trans context="on Home">Tiles</Trans>
          </PopoverTitle>
          <button
            type="button"
            onClick={() => {
              save(resetTiles(settings));
              announce(t`Original layout restored`);
            }}
          >
            <Trans context="restore Home defaults">Reset</Trans>
          </button>
        </div>
        <span className="sr-only" role="status">
          {announcement}
        </span>
        {requests ? (
          <p>
            <Icon name="lock" size={15} />
            <Trans context="cards waiting for the person">Needs you</Trans>
            <span>
              <Trans>always first</Trans>
            </span>
          </p>
        ) : null}
        {order.map((tile, index) => (
          <TileChoice
            key={tile}
            {...choice(tile)}
            onStart={
              order.length > 1
                ? (event) => {
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", names[tile]);
                    setDrag(tile);
                  }
                : undefined
            }
            onEnd={stopDragging}
            onTarget={drag && tile !== drag ? (over) => setTarget(over ? tile : null) : undefined}
            dropAt={
              drag && target === tile
                ? order.indexOf(drag) < index
                  ? "after"
                  : "before"
                : undefined
            }
            onDrop={drag && drag !== tile ? () => move(drag, tile) : undefined}
          >
            {order.length > 1 ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  // Open on click so a mouse press can become a drag.
                  onPointerDown={(event) => event.preventBaseUIHandler()}
                  onMouseDown={(event) => event.preventBaseUIHandler()}
                  aria-label={t`Move ${ph({ tile: names[tile] })}`}
                  title={t`Drag or choose a position`}
                >
                  <Icon name="list" size={15} />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="look-menu look-tile-move" align="start">
                  {index ? (
                    <DropdownMenuItem
                      label={t`Move up`}
                      onClick={() => move(tile, order[index - 1]!)}
                    >{t`Move up`}</DropdownMenuItem>
                  ) : null}
                  {index < order.length - 1 ? (
                    <DropdownMenuItem
                      label={t`Move down`}
                      onClick={() => move(tile, order[index + 1]!)}
                    >{t`Move down`}</DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </TileChoice>
        ))}
        <TileChoice {...choice("day")} />
      </PopoverContent>
    </Popover>
  );
}

function TileChoice({
  children,
  name,
  checked,
  empty,
  onChange,
  onStart,
  onEnd,
  onTarget,
  dropAt,
  onDrop,
}: {
  children?: React.ReactNode;
  name: string;
  checked: boolean;
  empty: boolean;
  onChange: (checked: boolean) => void;
  onStart?: DragEventHandler<HTMLFieldSetElement>;
  onEnd?: () => void;
  onTarget?: (over: boolean) => void;
  dropAt?: "before" | "after";
  onDrop?: () => void;
}) {
  const id = useId();
  return (
    <fieldset
      aria-label={name}
      data-drop={dropAt}
      onDragStart={onStart}
      onDragEnd={onEnd}
      onDragOver={
        onTarget
          ? (event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              onTarget(true);
            }
          : undefined
      }
      onDragLeave={
        onTarget
          ? (event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                onTarget(false);
            }
          : undefined
      }
      onDrop={
        onDrop
          ? (event) => {
              event.preventDefault();
              onDrop();
            }
          : undefined
      }
    >
      <div className="look-tile-choice">
        <div className="look-tile-drag" draggable={Boolean(onStart)}>
          {children ?? <span aria-hidden="true" />}
          <FieldLabel htmlFor={id}>
            {name}
            {empty && checked ? (
              <span id={`${id}-hint`}>
                <Trans context="an empty Home tile">when needed</Trans>
              </span>
            ) : null}
          </FieldLabel>
        </div>
        <Switch
          id={id}
          aria-label={name}
          aria-describedby={empty && checked ? `${id}-hint` : undefined}
          checked={checked}
          onCheckedChange={onChange}
        />
      </div>
    </fieldset>
  );
}
