#!/bin/sh
set -eu
chmod -R a+rX /opt/secondfire-desktop
install -m 644 /opt/secondfire-desktop/viewer-quality.js /usr/share/novnc/viewer-quality.js
rm /opt/secondfire-desktop/test_identity_state.py
chmod 755 /opt/secondfire-desktop/start-display /opt/secondfire-desktop/start-desktop /opt/secondfire-desktop/start-portal \
  /opt/secondfire-desktop/launch-* /opt/secondfire-desktop/compat-command
mkdir -p /opt/secondfire-desktop/compat-bin
for command in /usr/local/bin/rakazo-*; do
  name=${command##*/}
  mv "$command" "/usr/local/bin/secondfire-${name#rakazo-}"
  ln -s ../compat-command "/opt/secondfire-desktop/compat-bin/$name"
done
# compat-shim(after v0.40.0): servers from before the rename call these commands and paths, and
# launchers and wallpaper settings saved in existing homes name them.
ln -s secondfire-desktop /opt/koala-desktop
ln -s secondfire-computer /usr/local/bin/koala-computer
ln -s secondfire-page-browser /usr/local/bin/koala-page-browser
ln -s secondfire-browser /usr/local/bin/koala-browser
ln -s secondfire-computer-control /usr/local/bin/koala-computer-control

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
python3 -I /opt/secondfire-desktop/identity-state.py thunar /etc/xdg/Thunar/uca.xml
localedef -i it_IT -f UTF-8 it_IT.UTF-8
install -m 644 /opt/secondfire-desktop/secondfire-*.desktop /usr/share/xfce4/helpers/
# A home can have saved its preferred applications under the former helper names.
for helper in browser terminal; do
  ln -s "secondfire-$helper.desktop" "/usr/share/xfce4/helpers/koala-$helper.desktop"
done
sed -i -e "s/^WebBrowser=.*/WebBrowser=secondfire-browser/" \
  -e "s/^TerminalEmulator=.*/TerminalEmulator=secondfire-terminal/" /etc/xdg/xfce4/helpers.rc
install -D -m 644 /opt/secondfire-desktop/xfce/xfce4/terminal/terminalrc /etc/xdg/xfce4/terminal/terminalrc
install -m 644 /opt/secondfire-desktop/shell-locale.sh /etc/profile.d/secondfire-shell-locale.sh
ln -s secondfire-shell-locale.sh /etc/profile.d/koala-shell-locale.sh
printf '\n. /opt/secondfire-desktop/shell-locale.sh\n' >> /etc/bash.bashrc
ln -s /opt/secondfire-desktop/launch-thunar /usr/local/bin/thunar
ln -s /opt/secondfire-desktop/launch-xdg-open /usr/local/bin/xdg-open

# Existing home volumes keep pointing their browser launcher at browser.png in the former folder.
test -s /opt/secondfire-desktop/browser.png
test -s /opt/secondfire-desktop/wallpaper.png

install -d /usr/local/share/fonts/secondfire /usr/share/doc/secondfire-desktop/licenses
install -m 644 /opt/secondfire-desktop/fonts/Inter.ttf /usr/local/share/fonts/secondfire/Inter.ttf
install -m 644 /opt/secondfire-desktop/licenses/*.txt /usr/share/doc/secondfire-desktop/licenses/
fc-cache -f /usr/local/share/fonts/secondfire

install -D -m 644 /opt/secondfire-desktop/applications.menu /etc/xdg/menus/applications-merged/secondfire.menu

icons=/usr/share/icons/Secondfire
install -D -m 644 /opt/secondfire-desktop/icons/index.theme "$icons/index.theme"
python3 -I /opt/secondfire-desktop/icons/install.py "$icons" /opt/secondfire-desktop/thunar/icons/Secondfire
chmod -R a+rX "$icons" /opt/secondfire-desktop/thunar
# The previous panel refers to the menu icon by its absolute path.
ln -s "$icons/large/view-app-grid.svg" /opt/secondfire-desktop/piuma.svg
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t "$icons"
fi

theme=/usr/share/themes/Secondfire
install -d "$theme/gtk-3.0" "$theme/xfwm4"
install -m 644 /opt/secondfire-desktop/theme-index.theme "$theme/index.theme"
install -m 644 /opt/secondfire-desktop/gtk-3.0/*.css /opt/secondfire-desktop/gtk-3.0/*.gtkcss "$theme/gtk-3.0/"
install -m 644 /opt/secondfire-desktop/xfwm4/themerc /opt/secondfire-desktop/xfwm4/*.png "$theme/xfwm4/"

# GTK ignores the initial size without a position. Its fallback extends
# below the panel at 2x. Saved chooser geometry overrides these defaults.
install -m 644 /opt/secondfire-desktop/gtk-3.0/*.gschema.override /usr/share/glib-2.0/schemas/
/usr/lib/*/glib-2.0/glib-compile-schemas /usr/share/glib-2.0/schemas
