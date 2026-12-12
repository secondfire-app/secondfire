# Runtimes that start the image as root can install aliases before dropping privileges.
if [[ -L /home/.workspace ]]; then
  _koala_home=$(/usr/bin/readlink -f /home/.workspace)
  _koala_aliases=$(/usr/bin/setpriv --reuid=1000 --regid=1000 --init-groups --no-new-privs \
    /usr/bin/python3 -I /opt/koala-desktop/identity-state.py aliases "$_koala_home") || exit 1
  if [[ -n "$_koala_aliases" ]]; then
    mapfile -t _koala_alias_names <<<"$_koala_aliases"
    /usr/bin/python3 -I /opt/koala-desktop/identity-state.py install-aliases /home "${_koala_alias_names[@]}" || exit 1
  fi
fi
