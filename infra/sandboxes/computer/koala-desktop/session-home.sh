# The mounted workspace and browser launch commands keep their existing address.
. /opt/koala-desktop/identity.conf
export KOALA_AGENT_USER KOALA_AGENT_DISPLAY_NAME
if [ "${HOME:-/home/rakazo}" = /home/rakazo ]; then
  export HOME="/home/$KOALA_AGENT_USER"
fi
