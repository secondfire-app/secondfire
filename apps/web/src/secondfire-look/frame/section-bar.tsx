import { Trans, useLingui } from "@lingui/react/macro";
import { accountDisplay } from "@secondfire/core";
import { initials } from "@secondfire/core/secondfire-home";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@secondfire/ui-web";
import { useIsMobile } from "@secondfire/ui-web/hooks/use-mobile";
import { Fragment, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryUserId } from "../../lib/query/query";
import { chordKeys, chordLabel, isApplePlatform } from "../../pages/shell/shell-shortcuts";
import { openChatList, toggleChatList, useChatListState } from "../chats/chat-list-state";
import { Icon } from "../icons";
import { watchScrollEdges } from "../scroll-edges";
import { AccountButton } from "./account-button";
import { BarChooser } from "./bar-chooser";
import { useOpenSettings } from "./open-settings";
import { arrangeSections, changePin, MAX_SECTIONS } from "./section";
import type { Section } from "./use-sections";
import { useSections } from "./use-sections";

export function SectionBar({
  section,
  person,
}: {
  section: string;
  person: { name?: string; email?: string; image?: string | null };
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const openSettings = useOpenSettings();
  const [moreOpen, setMoreOpen] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const { sections, count, saved, preference, ready } = useSections(moreOpen, section);
  const bottom = useIsMobile();
  const settings = params.get("settings");
  const current = settings
    ? (sections.find((item) => item.settings === settings && settings !== "labs")?.id ?? "settings")
    : section;
  const { bar, more, fixed } = arrangeSections(
    sections.map(({ id }) => id),
    current,
    count,
    saved,
    bottom,
  );
  const shown = sections.filter(({ id }) => bar.includes(id));
  const others = sections.filter(({ id }) => more.includes(id));
  const account = accountDisplay(person, t`You`);
  const canPin = ready && !bottom && fixed.length < MAX_SECTIONS;
  const moreButton = useRef<HTMLButtonElement>(null);
  const open = (item: Section) => {
    // Beside the page, «Chat» from More brings the same list as its place in the bar.
    if (item.id === "chat" && !bottom) openChatList({ from: moreButton.current });
    else if (item.settings) openSettings(item.settings);
    else navigate(item.path);
  };
  return (
    <nav
      ref={bottom ? undefined : watchScrollEdges}
      className="look-bar"
      aria-label={t`Sections`}
      data-testid="look-bar"
      data-symbols={(!bottom && saved.symbols) || undefined}
    >
      {shown.map((item, index) => (
        <Fragment key={item.id}>
          {!item.work && shown[index - 1]?.work ? <hr /> : null}
          {item.id === "chat" && !bottom ? (
            <ChatButton item={item} current={current === item.id} />
          ) : (
            <SectionLink item={item} current={current === item.id} />
          )}
        </Fragment>
      ))}
      <DropdownMenu open={moreOpen} onOpenChange={setMoreOpen}>
        <DropdownMenuTrigger
          ref={moreButton}
          className="look-item"
          aria-label={t({ message: "More", context: "more app sections" })}
        >
          <Icon name="more" />
          <span>
            <Trans context="more app sections">More</Trans>
          </span>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          ref={watchScrollEdges}
          className="look-menu look-menu-more"
          aria-label={t`Other sections`}
          side={bottom ? "top" : "right"}
          align={bottom ? "center" : "end"}
          alignOffset={bottom ? 0 : -104}
          sideOffset={9}
        >
          {others.map((item) => {
            const { id, name, icon, line } = item;
            return (
              <div key={id} role="presentation" className="look-more-section">
                <DropdownMenuItem onClick={() => open(item)} label={name}>
                  <Icon name={icon} size={19} />
                  <span className="look-menu-text">
                    <b>{name}</b>
                    {line}
                  </span>
                </DropdownMenuItem>
                {canPin ? (
                  <DropdownMenuItem
                    className="look-pin"
                    aria-label={t`Keep ${name} in the bar`}
                    title={t`Keep ${name} in the bar`}
                    onClick={() => preference.set({ ...saved, chosen: changePin(fixed, id) })}
                  >
                    <Icon name="pin" size={16} />
                  </DropdownMenuItem>
                ) : null}
              </div>
            );
          })}
          {bottom ? null : (
            <DropdownMenuItem
              className="look-choose"
              onClick={() => openChatList({ activity: true, from: moreButton.current })}
            >
              <Icon name="clock" size={19} />
              <span>
                <Trans>Activity</Trans>
              </span>
            </DropdownMenuItem>
          )}
          {!bottom && ready ? (
            <>
              {others.length ? <DropdownMenuSeparator /> : null}
              <DropdownMenuItem className="look-choose" onClick={() => setChoosing(true)}>
                <Icon name="sliders" size={19} />
                <span>
                  <Trans>Choose sections for the bar</Trans>
                </span>
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="look-bar-gap" />
      <button
        type="button"
        className="look-item"
        onClick={() => openSettings("general")}
        aria-current={current === "settings" ? "page" : undefined}
      >
        <Icon name="settings" />
        <span>
          <Trans>Settings</Trans>
        </span>
      </button>
      {bottom ? (
        <button
          type="button"
          className="look-me"
          title={t`Your profile`}
          aria-label={t`${account.label}, your profile`}
          onClick={() => openSettings("general", "#profile")}
        >
          {account.image ? (
            <img src={account.image} alt="" />
          ) : (
            initials(person.name ?? "") || account.initial
          )}
        </button>
      ) : (
        <AccountButton
          label={t`${account.label}, your account`}
          content={
            account.image ? (
              <img src={account.image} alt="" />
            ) : (
              initials(person.name ?? "") || account.initial
            )
          }
        />
      )}
      {choosing ? <BarChooser onClose={() => setChoosing(false)} /> : null}
    </nav>
  );
}

/** Beside the page, «Chat» brings the list over it and leaves the page where it was. */
function ChatButton({ item, current }: { item: Section; current: boolean }) {
  const { t } = useLingui();
  const userId = useQueryUserId();
  const { open } = useChatListState(userId ?? undefined);
  const apple = isApplePlatform();
  return (
    <button
      type="button"
      className="look-item"
      aria-label={item.name}
      title={`${t`Chats`} ${chordLabel({ apple }, chordKeys({ apple }, "B"))}`}
      aria-current={current ? "page" : undefined}
      aria-expanded={open}
      aria-keyshortcuts={apple ? "Meta+B" : "Control+B"}
      data-popup-open={open || undefined}
      onClick={toggleChatList}
    >
      <Icon name={item.icon} />
      <span>{item.short ?? item.name}</span>
    </button>
  );
}

function SectionLink({ item, current }: { item: Section; current: boolean }) {
  const open = useOpenSettings();
  const content = (
    <>
      <Icon name={item.icon} />
      <span>{item.short ?? item.name}</span>
    </>
  );
  const labels = {
    className: "look-item",
    title: item.settings ? item.line : item.short ? item.name : undefined,
    "aria-label": item.short ? item.name : undefined,
    "aria-current": current ? ("page" as const) : undefined,
  };
  return item.settings ? (
    <button type="button" {...labels} onClick={() => open(item.settings)}>
      {content}
    </button>
  ) : (
    <Link to={item.path} {...labels}>
      {content}
    </Link>
  );
}
