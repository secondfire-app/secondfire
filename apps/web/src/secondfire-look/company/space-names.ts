import { useLingui } from "@lingui/react/macro";
import { showReversingMarks } from "@secondfire/core";
import { useQuery } from "@tanstack/react-query";
import { queryClient, useQueryUserId } from "../../lib/query/query";
import { organizationsQuery } from "../../lib/spaces/organizations";

/** Only the original Space shares the sign-up company's id. Names stay editable as stored. */
export function useSpaceName() {
  const { t } = useLingui();
  const { data } = useQuery(
    { ...organizationsQuery(useQueryUserId()), enabled: false },
    queryClient,
  );
  const signupId = data?.organizations.find((item) => item.fromSignup)?.id;
  return (id: string, name: string) =>
    id === signupId && name === "Personal" ? t`Personal` : showReversingMarks(name);
}
