# The mounted workspace and browser launch commands keep their existing address.
. /opt/koala-desktop/identity.conf
export KOALA_AGENT_USER KOALA_AGENT_DISPLAY_NAME
case "${HOME:-/home/rakazo}" in
  /home/rakazo|/home/rakazo/) export HOME="/home/$KOALA_AGENT_USER" ;;
esac
