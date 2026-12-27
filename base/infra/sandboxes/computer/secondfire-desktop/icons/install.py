"""Install Lucide paths under the names requested by GTK, XFCE and GIO."""

from pathlib import Path
import sys
import xml.etree.ElementTree as ET


def install(target: Path, *, thunar: bool = False) -> None:
    source = Path(__file__).parent
    ET.register_namespace("", "http://www.w3.org/2000/svg")
    sheet = ET.parse(source / "lucide.svg").getroot()
    # Thunar caches the same regular file icon for selected and unselected
    # items. GTK's foreground color only reaches the text.
    if thunar:
        sheet.set("stroke", "#ffffff")
    drawings = {group.attrib["id"]: group for group in sheet[0]}
    # XFCE uses intrinsic dimensions for a saved absolute launcher path.
    sizes = {"scalable": ("24", sheet.attrib["stroke-width"]), "large": ("48", "1.25")}
    for directory in sizes:
        (target / directory).mkdir(parents=True, exist_ok=True)

    for line in (source / "names").read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        drawing, *names = line.split()
        # Some places share a drawing with a toolbar action or application.
        if thunar and drawing != "file" and not drawing.startswith("file-"):
            names = [
                name for name in names
                if name.startswith(("folder", "drive-", "user-", "network-", "inode-", "x-office-", "application-x-"))
                or name in {"computer", "document-open-recent", "go-home", "text-calendar"}
            ]
            if not names:
                continue
        name, *aliases = names
        svg = ET.Element(sheet.tag, sheet.attrib)
        svg.extend(drawings[drawing])
        # GTK recolors symbolic icons by forcing a fill on every SVG shape.
        # Preserve the open counters and line work of stroke-based icons.
        for shape in svg:
            shape.set("style", "fill:none !important")
        for directory, (size, stroke) in sizes.items():
            svg.set("width", size)
            svg.set("height", size)
            svg.set("stroke-width", stroke)
            dest = target / directory
            icon = dest / f"{name}.svg"
            ET.ElementTree(svg).write(icon, encoding="utf-8")
            # GTK requests symbolic names even when the regular icon is monochrome.
            for alias in (name, *aliases):
                if alias != name:
                    (dest / f"{alias}.svg").symlink_to(icon.name)
                if not thunar:
                    (dest / f"{alias}-symbolic.svg").symlink_to(icon.name)


if __name__ == "__main__":
    install(Path(sys.argv[1]))
    install(Path(sys.argv[2]), thunar=True)
