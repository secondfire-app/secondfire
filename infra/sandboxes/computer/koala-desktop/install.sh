#!/bin/sh
set -eu
chmod -R a+rX /opt/koala-desktop
install -m 644 /opt/koala-desktop/viewer-quality.js /usr/share/novnc/viewer-quality.js
rm /opt/koala-desktop/test_identity_state.py
chmod 755 /opt/koala-desktop/start-display /opt/koala-desktop/start-desktop /opt/koala-desktop/start-portal \
  /opt/koala-desktop/launch-* /opt/koala-desktop/compat-command
mkdir -p /opt/koala-desktop/compat-bin
for command in /usr/local/bin/rakazo-*; do
  name=${command##*/}
  mv "$command" "/usr/local/bin/koala-${name#rakazo-}"
  ln -s ../compat-command "/opt/koala-desktop/compat-bin/$name"
done

# Start the desktop components directly. The managed display needs no login,
# power manager, screen locker or notification daemon.
apt-get update
# Debian slim omits message catalogs, including those in the already installed GTK package.
DEBIAN_FRONTEND=noninteractive apt-get -o 'Dpkg::Options::=--path-include=/usr/share/locale/it*' \
  install -y --no-install-recommends --reinstall \
  adwaita-icon-theme libglib2.0-data libgtk-3-common librsvg2-common thunar xdg-desktop-portal-gtk \
  xfce4-appfinder xfce4-panel xfce4-settings xfce4-terminal xfdesktop4 xfwm4
rm -rf /var/lib/apt/lists/*
# BuildKit creates /etc/xdg with the 644 mode of the first COPY --chmod into it. The desktop user
# must enter it to read the Applications menu and the XFCE defaults.
chmod 755 /etc/xdg
python3 -I /opt/koala-desktop/identity-state.py thunar /etc/xdg/Thunar/uca.xml
localedef -i it_IT -f UTF-8 it_IT.UTF-8
install -m 644 /opt/koala-desktop/koala-*.desktop /usr/share/xfce4/helpers/
sed -i -e "s/^WebBrowser=.*/WebBrowser=koala-browser/" \
  -e "s/^TerminalEmulator=.*/TerminalEmulator=koala-terminal/" /etc/xdg/xfce4/helpers.rc
install -D -m 644 /opt/koala-desktop/xfce/xfce4/terminal/terminalrc /etc/xdg/xfce4/terminal/terminalrc
install -m 644 /opt/koala-desktop/shell-locale.sh /etc/profile.d/koala-shell-locale.sh
printf '\n. /opt/koala-desktop/shell-locale.sh\n' >> /etc/bash.bashrc
ln -s /opt/koala-desktop/launch-thunar /usr/local/bin/thunar
ln -s /opt/koala-desktop/launch-xdg-open /usr/local/bin/xdg-open

# Existing home volumes keep pointing their browser launcher at /opt/koala-desktop/browser.png.
test -s /opt/koala-desktop/browser.png
test -s /opt/koala-desktop/wallpaper.png

install -d /usr/local/share/fonts/koala /usr/share/doc/koala-desktop/licenses
install -m 644 /opt/koala-desktop/fonts/Inter.ttf /usr/local/share/fonts/koala/Inter.ttf
install -m 644 /opt/koala-desktop/licenses/*.txt /usr/share/doc/koala-desktop/licenses/
fc-cache -f /usr/local/share/fonts/koala

install -D -m 644 /opt/koala-desktop/applications.menu /etc/xdg/menus/applications-merged/secondfire.menu

icons=/usr/share/icons/Secondfire
install -D -m 644 /opt/koala-desktop/icons/index.theme "$icons/index.theme"
python3 -I /opt/koala-desktop/icons/install.py "$icons" /opt/koala-desktop/thunar/icons/Secondfire
chmod -R a+rX "$icons" /opt/koala-desktop/thunar
# The previous panel refers to the menu icon by its absolute path.
ln -s "$icons/large/view-app-grid.svg" /opt/koala-desktop/piuma.svg
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t "$icons"
fi

theme=/usr/share/themes/Secondfire
install -d "$theme/gtk-3.0" "$theme/xfwm4"
install -m 644 /opt/koala-desktop/theme-index.theme "$theme/index.theme"
install -m 644 /opt/koala-desktop/gtk-3.0/*.css /opt/koala-desktop/gtk-3.0/*.gtkcss "$theme/gtk-3.0/"
install -m 644 /opt/koala-desktop/xfwm4/themerc /opt/koala-desktop/xfwm4/*.png "$theme/xfwm4/"

# GTK ignores the initial size without a position. Its fallback extends
# below the panel at 2x. Saved chooser geometry overrides these defaults.
install -m 644 /opt/koala-desktop/gtk-3.0/*.gschema.override /usr/share/glib-2.0/schemas/
/usr/lib/*/glib-2.0/glib-compile-schemas /usr/share/glib-2.0/schemas
