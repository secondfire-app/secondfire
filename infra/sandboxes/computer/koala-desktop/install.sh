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

# Existing home volumes also use this path for their browser launcher.
icons=/usr/share/icons/hicolor
for icon in chromium google-chrome brave-browser org.xfce.webbrowser; do
  for file in "$icons/48x48/apps/$icon.png" "$icons"/*/apps/"$icon.png"; do
    if [ -s "$file" ]; then
      install -m 644 "$file" /opt/koala-desktop/browser.png
      break 2
    fi
  done
done
if [ ! -s /opt/koala-desktop/browser.png ]; then
  convert -size 48x48 xc:none -fill '#3584e4' -draw 'circle 24,24 24,2' \
    -fill none -stroke white -strokewidth 2 \
    -draw 'ellipse 24,24 10,20 0,360 line 4,24 44,24' -strip /opt/koala-desktop/browser.png
fi

install -d /usr/share/themes/Koala/gtk-3.0
install -m 644 /opt/koala-desktop/gtk-3.0/*.css /usr/share/themes/Koala/gtk-3.0/

# Render the folds once at image build time. XFCE only loads a static background.
convert -size 1280x800 gradient:'#bdbdbd-#cbcbcb' \
  -fill '#dfdfdf' -draw 'path "M 720,840 Q 1280,650 1320,310 L 1320,840 Z"' \
  -blur 0x80 \
  -fill '#d9d9d9' -draw 'path "M -20,-50 C 330,350 660,420 710,830 L -20,830 Z"' \
  -stroke '#e7e7e7' -strokewidth 32 -fill none \
  -draw 'path "M 100,-50 C 400,320 720,430 830,830"' -blur 0x24 \
  -stroke '#eeeeee' -strokewidth 12 \
  -draw 'path "M 20,-50 C 330,350 660,420 720,830"' -blur 0x9 \
  -depth 8 -strip /opt/koala-desktop/wallpaper.png
