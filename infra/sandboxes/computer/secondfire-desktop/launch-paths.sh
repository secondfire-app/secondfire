# Source in launchers. Translate only whole local path prefixes, preserving URI escapes.
secondfire_launch_path() {
  secondfire_path=$1
  case "$1" in
    file:///*) secondfire_uri=file:// ;;
    /*) secondfire_uri= ;;
    *) return ;;
  esac
  secondfire_local=${1#"$secondfire_uri"}
  case "$secondfire_local" in
    /home/*) ;;
    *) return ;;
  esac
  secondfire_name=${secondfire_local#/home/}
  secondfire_name=${secondfire_name%%/*}
  [ -z "$secondfire_uri" ] || secondfire_name=${secondfire_name%%[?#]*}
  case "$secondfire_name" in
    .workspace|rakazo) ;;
    *)
      if { [ -e "/home/$secondfire_name" ] && ! [ "/home/$secondfire_name" -ef "$HOME" ]; } ||
        ! grep -Fxqs -- "$secondfire_name" "$HOME/.config/secondfire-desktop-home-names" \
          "$HOME/.config/koala-desktop-home-names"; then
        return
      fi
      ;;
  esac
  secondfire_path="$secondfire_uri$HOME${secondfire_local#"/home/$secondfire_name"}"
}
