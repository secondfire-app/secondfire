if [ "${LC_MESSAGES:-}" = it_IT.UTF-8 ] && [ "${LANGUAGE:-}" = it ]; then
  unset LANGUAGE LC_MESSAGES LC_ALL
  export LANG=C.UTF-8
fi
