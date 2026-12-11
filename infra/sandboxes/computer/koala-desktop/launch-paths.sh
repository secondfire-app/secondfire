# Source in launchers. Translate only whole local path prefixes, preserving URI escapes.
koala_launch_path() {
  koala_path=$1
  case "$1" in
    file:///*) koala_uri=file:// ;;
    /*) koala_uri= ;;
    *) return ;;
  esac
  koala_local=${1#"$koala_uri"}
  case "$koala_local" in
    /home/*) ;;
    *) return ;;
  esac
  koala_name=${koala_local#/home/}
  koala_name=${koala_name%%/*}
  [ -z "$koala_uri" ] || koala_name=${koala_name%%[?#]*}
  case "$koala_name" in
    .workspace|rakazo) ;;
    *)
      koala_history="$HOME/.config/koala-desktop-home-names"
      if { [ -e "/home/$koala_name" ] && ! [ "/home/$koala_name" -ef "$HOME" ]; } ||
        ! grep -Fxq -- "$koala_name" "$koala_history" 2>/dev/null; then
        return
      fi
      ;;
  esac
  koala_path="$koala_uri$HOME${koala_local#"/home/$koala_name"}"
}
