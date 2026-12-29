import { ph } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { HomeTile, MovableTile, TileSettings } from "@secondfire/core/secondfire-home";
import { moveTile } from "@secondfire/core/secondfire-home";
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
import { useId, useState } from "react";
import { Icon } from "../icons";
import "./tile-chooser.css";

export function TileChooser({
  settings,
  save,
  order,
  day,
  visible,
  requests,
}: {
  settings: TileSettings;
  save: (settings: TileSettings) => void;
  order: MovableTile[];
  day: boolean;
  visible: (tile: HomeTile) => boolean;
  requests: boolean;
}) {
  const { t } = useLingui();
  const [drag, setDrag] = useState<MovableTile | null>(null);
  const [announcement, announce] = useState("");
  const names: Record<HomeTile, string> = {
    working: t`At work now`,
    finished: t`Last finished chats`,
    automations: t`Today's automations`,
    computers: t`At the computer`,
    day: t({ message: "The day", context: "tile on Home" }),
  };

  function move(tile: MovableTile, onto: MovableTile) {
    const position = order.indexOf(onto) + 1;
    save(moveTile(settings, tile, onto));
    announce(t`${ph({ tile: names[tile] })}, position ${ph({ position })}`);
    setDrag(null);
  }

  return (
    <Popover>
      <PopoverTrigger className="look-button look-customize" data-tone="page">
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
              save({});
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
            name={names[tile]}
            checked={visible(tile)}
            onChange={(checked) =>
              save({ ...settings, show: { ...settings.show, [tile]: checked } })
            }
            onDrop={drag ? () => move(drag, tile) : undefined}
          >
            {order.length > 1 ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  draggable
                  // Open on click so a mouse press can become a drag.
                  onPointerDown={(event) => event.preventBaseUIHandler()}
                  onMouseDown={(event) => event.preventBaseUIHandler()}
                  aria-label={t`Move ${ph({ tile: names[tile] })}`}
                  title={t`Drag or choose a position`}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", names[tile]);
                    setDrag(tile);
                  }}
                  onDragEnd={() => setDrag(null)}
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
        {day ? (
          <TileChoice
            name={names.day}
            checked={visible("day")}
            onChange={(checked) => save({ ...settings, show: { ...settings.show, day: checked } })}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

function TileChoice({
  children,
  name,
  checked,
  onChange,
  onDrop,
}: {
  children?: React.ReactNode;
  name: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  onDrop?: () => void;
}) {
  const id = useId();
  return (
    <fieldset
      aria-label={name}
      onDragOver={onDrop ? (event) => event.preventDefault() : undefined}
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
        {children ?? <Icon name="list" size={15} />}
        <FieldLabel htmlFor={id}>{name}</FieldLabel>
        <Switch id={id} aria-label={name} checked={checked} onCheckedChange={onChange} />
      </div>
    </fieldset>
  );
}
