from pathlib import Path
import sys
p=Path(sys.argv[1])
s=p.read_text()
needle="  desktop.desktopUpdater.subscribe((update) => prefetchForUpdate(desktop.localStack, update));"
assert s.count(needle)==1
p.write_text('import { control } from "./trial-control.js";\n'+s.replace(needle,needle+'\n  control(desktop.desktopUpdater, installUpdate);'))
