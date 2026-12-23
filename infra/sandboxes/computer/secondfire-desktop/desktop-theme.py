"""Prepare per-display XFCE settings while preserving user customizations."""

from __future__ import annotations

import os
from pathlib import Path
import shutil
import stat
import sys
import tempfile
import xml.etree.ElementTree as ET

WALLPAPER_PATH = "/opt/secondfire-desktop/wallpaper.png"

LEGACY_WALLPAPER_PREFIXES = (
    "/usr/share/backgrounds/xfce/",
    "/usr/share/images/desktop-base/",
)
LEGACY_WALLPAPER_PATHS = {
    "",
    WALLPAPER_PATH,
    # compat-shim(after v0.40.0): homes from before the rename name the former folder.
    "/opt/koala-desktop/wallpaper.png",
}
LEGACY_GTK_THEMES = {"", "Adwaita", "Koala"}
LEGACY_ICON_THEMES = {"", "Adwaita", "Koala"}
LEGACY_XFWM_THEMES = {"", "Default", "Default-hdpi", "Default-xhdpi", "Koala"}
LEGACY_FONTS = {"", "Sans 10", "DejaVu Sans 10"}
LEGACY_TITLE_FONTS = {"", "Sans Bold 9", "Sans Bold 10", "DejaVu Sans Bold 10"}
LEGACY_PANEL_PLUGIN_SETS = (
    ["5", "4", "1", "2", "6", "3", "7", "8"],
    ["4", "1", "2", "3", "5", "6"],
)


def replace_text(path: Path, text: str) -> None:
    fd, temporary = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            if path.exists() and not path.is_symlink():
                os.fchmod(stream.fileno(), stat.S_IMODE(path.stat().st_mode))
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        Path(temporary).unlink(missing_ok=True)


def try_replace_user_file(path: Path, text: str) -> None:
    try:
        replace_text(path, text)
    except OSError:
        # Read-only user config directories must not block session startup.
        return


def parse_xml(path: Path) -> ET.ElementTree | None:
    if path.is_symlink() or not path.is_file():
        return None
    try:
        return ET.parse(path)
    except (ET.ParseError, OSError):
        return None


def serialize_xml(tree: ET.ElementTree) -> str:
    root = tree.getroot()
    ET.indent(root, space="  ")
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="unicode") + "\n"


def find_property(parent: ET.Element, *names: str) -> ET.Element | None:
    node = parent
    for name in names:
        node = next(
            (child for child in node if child.tag == "property" and child.get("name") == name),
            None,
        )
        if node is None:
            return None
    return node


def ensure_property(parent: ET.Element, *names: str) -> ET.Element:
    node = parent
    for name in names:
        child = next(
            (item for item in node if item.tag == "property" and item.get("name") == name),
            None,
        )
        if child is None:
            child = ET.SubElement(node, "property", {"name": name, "type": "empty"})
        node = child
    return node


def set_property(parent: ET.Element, path: tuple[str, ...], prop_type: str, value: str) -> None:
    node = ensure_property(parent, *path)
    node.set("type", prop_type)
    node.set("value", value)
    for child in list(node):
        node.remove(child)


def is_legacy_wallpaper(value: str | None) -> bool:
    if value is None:
        return True
    cleaned = value.strip()
    return cleaned in LEGACY_WALLPAPER_PATHS or cleaned.startswith(LEGACY_WALLPAPER_PREFIXES)


def copy_children(source: ET.Element, target: ET.Element) -> None:
    for child in source:
        if child.tag != "property":
            continue
        name = child.get("name")
        if not name:
            continue
        existing = find_property(target, name)
        if existing is not None:
            target.remove(existing)
        target.append(ET.fromstring(ET.tostring(child, encoding="unicode")))


def is_custom_workspace_backdrop(workspace: ET.Element) -> bool:
    image_prop = find_property(workspace, "last-image")
    if image_prop is None:
        image_prop = find_property(workspace, "image-path")
    style_prop = find_property(workspace, "image-style")
    if image_prop is not None and not is_legacy_wallpaper(image_prop.get("value")):
        return True
    if style_prop is not None and style_prop.get("value") == "0":
        # Explicit solid-color backdrop (no image) chosen by the user.
        if find_property(workspace, "rgba1") is not None or find_property(workspace, "color-style") is not None:
            return True
    return False


def merge_desktop_channel(user_file: Path, default_file: Path, session_file: Path) -> None:
    user_tree = parse_xml(user_file)
    default_tree = parse_xml(default_file)
    if user_tree is None or default_tree is None:
        return

    user_root = user_tree.getroot()
    session_root = default_tree.getroot()

    # Preserve non-backdrop user settings (such as desktop-icons preferences).
    for child in user_root:
        if child.tag == "property" and child.get("name") != "backdrop":
            existing = find_property(session_root, child.get("name", ""))
            if existing is not None:
                session_root.remove(existing)
            session_root.append(ET.fromstring(ET.tostring(child, encoding="unicode")))

    backdrop = find_property(user_root, "backdrop")
    custom_workspace: ET.Element | None = None

    if backdrop is not None:
        for screen in backdrop:
            if screen.tag != "property":
                continue
            for monitor in screen:
                if monitor.tag != "property":
                    continue
                for workspace in monitor:
                    if workspace.tag != "property":
                        continue
                    if is_custom_workspace_backdrop(workspace):
                        if custom_workspace is None or monitor.get("name") == "monitorscreen":
                            custom_workspace = workspace

    if custom_workspace is not None:
        target_ws = ensure_property(session_root, "backdrop", "screen0", "monitorscreen", "workspace0")
        for child in list(target_ws):
            target_ws.remove(child)
        copy_children(custom_workspace, target_ws)
    # Otherwise the image's wallpaper applies in the session only: the previous image, which can
    # still boot this home, does not have the new folder.

    replace_text(session_file, serialize_xml(default_tree))


def merge_xsettings_channel(user_file: Path, default_file: Path, session_file: Path) -> None:
    user_tree = parse_xml(user_file)
    default_tree = parse_xml(default_file)
    if user_tree is None or default_tree is None:
        return

    user_root = user_tree.getroot()
    session_root = default_tree.getroot()
    migrated = False

    for group in user_root:
        if group.tag != "property":
            continue
        group_name = group.get("name", "")
        for item in group:
            if item.tag != "property":
                continue
            item_name = item.get("name", "")
            value = item.get("value")
            prop_type = item.get("type", "string")
            # Apply image defaults in the session only. A reused home can still
            # boot its previous image, which does not ship the new theme.
            if group_name == "Net" and item_name == "ThemeName" and value in LEGACY_GTK_THEMES:
                continue
            if group_name == "Net" and item_name == "IconThemeName" and value in LEGACY_ICON_THEMES:
                continue
            if group_name == "Gtk" and item_name == "FontName":
                if value in LEGACY_FONTS:
                    if value != "Inter 10":
                        item.set("value", "Inter 10")
                        migrated = True
                    continue
            elif group_name == "Gdk" and item_name == "WindowScalingFactor":
                # Preserve the managed 2x display scale.
                continue
            elif group_name == "Xft" and item_name == "HintStyle" and value == "hintfull":
                continue
            if value is not None:
                set_property(session_root, (group_name, item_name), prop_type, value)

    if migrated:
        try_replace_user_file(user_file, serialize_xml(user_tree))
    replace_text(session_file, serialize_xml(default_tree))


def merge_xfwm4_channel(user_file: Path, default_file: Path, session_file: Path) -> None:
    user_tree = parse_xml(user_file)
    default_tree = parse_xml(default_file)
    if user_tree is None or default_tree is None:
        return

    user_root = user_tree.getroot()
    session_root = default_tree.getroot()
    migrated = False

    general = find_property(user_root, "general")
    if general is not None:
        for item in general:
            if item.tag != "property":
                continue
            name = item.get("name", "")
            value = item.get("value")
            prop_type = item.get("type", "string")
            if name == "use_compositing":
                continue
            if name == "theme" and value in LEGACY_XFWM_THEMES:
                continue
            if name == "title_font":
                if value in LEGACY_TITLE_FONTS:
                    if value != "Inter SemiBold 10":
                        item.set("value", "Inter SemiBold 10")
                        migrated = True
                    continue
            if value is not None:
                set_property(session_root, ("general", name), prop_type, value)

    if migrated:
        try_replace_user_file(user_file, serialize_xml(user_tree))
    replace_text(session_file, serialize_xml(default_tree))


def is_legacy_panel_config(user_root: ET.Element) -> bool:
    panel_1 = find_property(user_root, "panels", "panel-1")
    if panel_1 is None:
        return False
    size = find_property(panel_1, "size")
    plugins = find_property(panel_1, "plugin-ids")
    appmenu_icon = find_property(user_root, "plugins", "plugin-4", "button-icon")
    if size is None or plugins is None or appmenu_icon is None:
        return False
    plugin_ids = [child.get("value", "") for child in plugins if child.tag == "value"]
    return (
        size.get("value") == "32"
        and appmenu_icon.get("value") == "org.xfce.panel.applicationsmenu"
        and plugin_ids in LEGACY_PANEL_PLUGIN_SETS
    )


def merge_panel_channel(user_file: Path, default_file: Path, session_file: Path) -> None:
    user_tree = parse_xml(user_file)
    if user_tree is None:
        return
    if is_legacy_panel_config(user_tree.getroot()):
        # In the session only: the previous image does not have the launchers this file names.
        shutil.copyfile(default_file, session_file)
    else:
        shutil.copyfile(user_file, session_file)


def use_saved_launchers(session_file: Path, panel_dir: Path) -> None:
    """compat-shim(after v0.40.0): keep the launchers a home saved under their former names."""
    tree = parse_xml(session_file)
    plugins = None if tree is None else find_property(tree.getroot(), "plugins")
    if tree is None or plugins is None:
        return
    for plugin in plugins:
        folder = panel_dir / plugin.get("name", "").replace("plugin-", "launcher-")
        for item in find_property(plugin, "items") or ():
            name = item.get("value", "")
            former = name.replace("secondfire-", "koala-", 1)
            if not (folder / name).exists() and (folder / former).is_file():
                item.set("value", former)
    replace_text(session_file, serialize_xml(tree))


def merge_thunar_channel(user_file: Path, default_file: Path, session_file: Path) -> None:
    user_tree = parse_xml(user_file)
    default_tree = parse_xml(default_file)
    if user_tree is None or default_tree is None:
        return
    copy_children(user_tree.getroot(), default_tree.getroot())
    replace_text(session_file, serialize_xml(default_tree))


def prepare_session_xfconf(
    home: Path,
    defaults_dir: Path,
    session_dir: Path,
    config_home: Path | None = None,
) -> None:
    session_dir.mkdir(parents=True, exist_ok=True)
    for item in defaults_dir.iterdir():
        if item.is_file() and not item.is_symlink():
            shutil.copyfile(item, session_dir / item.name)

    base_config = config_home if config_home is not None else home / ".config"
    merge_user_channels(base_config, defaults_dir, session_dir)
    use_saved_launchers(session_dir / "xfce4-panel.xml", base_config / "xfce4/panel")


def merge_user_channels(base_config: Path, defaults_dir: Path, session_dir: Path) -> None:
    user_dir = base_config / "xfce4/xfconf/xfce-perchannel-xml"
    if user_dir.is_symlink() or not user_dir.is_dir():
        return

    mergers = {
        "thunar.xml": merge_thunar_channel,
        "xfce4-desktop.xml": merge_desktop_channel,
        "xsettings.xml": merge_xsettings_channel,
        "xfwm4.xml": merge_xfwm4_channel,
        "xfce4-panel.xml": merge_panel_channel,
    }

    for entry in sorted(user_dir.iterdir()):
        if entry.is_symlink() or not entry.is_file() or entry.suffix != ".xml":
            continue
        merger = mergers.get(entry.name)
        if merger is not None:
            default_file = defaults_dir / entry.name
            if default_file.is_file():
                merger(entry, default_file, session_dir / entry.name)
        else:
            shutil.copyfile(entry, session_dir / entry.name)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit("usage: desktop-theme.py <home> <defaults-xfconf-dir> <session-xfconf-dir>")
    raw_config_home = os.environ.get("XDG_CONFIG_HOME")
    prepare_session_xfconf(
        Path(sys.argv[1]),
        Path(sys.argv[2]),
        Path(sys.argv[3]),
        Path(raw_config_home) if raw_config_home else None,
    )
