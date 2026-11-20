// Upstream migrations introduced on 20 November. Earlier fork fixtures must keep their
// pinned SQL history byte for byte even though these new names sort before 2999 migrations.
export const NOVEMBER_20_UPSTREAM_MIGRATIONS: ReadonlySet<string> = new Set([
  "20261230130400_computer_size_allowance",
  "20261230130400_routine_resume_on_restore",
  "20261230130500_meeting_allowance_uses",
  "20261231120000_computer_home_versions",
  "20261231120000_pruned_message_nonces",
  "20261231130000_push_registrations_unmirror",
  "20261231130100_drop_push_registrations_unmirror",
  "20261231140000_computer_allowance_grants",
  "20261231140000_computer_size_per_computer",
  "20261231140100_drop_organization_computer_size",
]);
