#!/bin/sh
set -eu
chmod -R a+rX /opt/koala-desktop
rm /opt/koala-desktop/test_identity_state.py
chmod 755 /opt/koala-desktop/start-desktop /opt/koala-desktop/start-portal \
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

convert -size 64x64 xc:none -fill '#333338' \
  -draw 'roundrectangle 4,9 59,54 8,8' \
  -fill '#f5f4f1' -draw 'roundrectangle 8,24 55,50 4,4 circle 14,17 16,17 circle 22,17 24,17' \
  -strip /opt/koala-desktop/browser.png

convert -size 1280x800 gradient:'#0b0b0b-#26262a' \
  -fill '#303035' -draw 'path "M 0,625 C 320,710 680,675 1280,240 L 1280,800 L 0,800 Z"' \
  -fill '#232326' -draw 'path "M 0,720 C 420,755 850,580 1280,385 L 1280,800 L 0,800 Z"' \
  -fill none -stroke '#4a4a50' -strokewidth 1 \
  -draw 'path "M 0,625 C 320,710 680,675 1280,240"' \
  -strip /opt/koala-desktop/wallpaper.png
