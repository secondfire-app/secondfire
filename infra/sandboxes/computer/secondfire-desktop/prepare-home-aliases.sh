# Runtimes that start the image as root can install aliases before dropping privileges.
if [[ -L /home/.workspace ]]; then
  _secondfire_home=$(/usr/bin/readlink -f /home/.workspace)
  _secondfire_aliases=$(/usr/bin/setpriv --reuid=1000 --regid=1000 --init-groups --no-new-privs \
    /usr/bin/python3 -I /opt/secondfire-desktop/identity-state.py aliases "$_secondfire_home") || exit 1
  if [[ -n "$_secondfire_aliases" ]]; then
    mapfile -t _secondfire_alias_names <<<"$_secondfire_aliases"
    /usr/bin/python3 -I /opt/secondfire-desktop/identity-state.py install-aliases /home "${_secondfire_alias_names[@]}" || exit 1
  fi
fi
