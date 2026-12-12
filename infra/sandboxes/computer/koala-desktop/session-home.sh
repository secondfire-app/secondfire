# Resolve the stable mount address before displaying or expanding the home path.
. /opt/koala-desktop/identity.conf
export KOALA_AGENT_USER KOALA_AGENT_DISPLAY_NAME
case "${HOME:-/home/.workspace}" in
  /home/.workspace|/home/.workspace/|/home/rakazo|/home/rakazo/) export HOME="/home/$KOALA_AGENT_USER" ;;
esac
