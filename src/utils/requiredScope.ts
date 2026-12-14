/**
 * The Cloud ALM API permission (XSUAA scope) a tool needs, derived from its
 * name. Cloud ALM answers a missing one with a bare HTTP 403, which says
 * nothing about which `authorities` entry the service instance lacks; the
 * hierarchy tools, for one, need `processhierarchy.read`, which is easy to
 * miss next to `processmanagement.*` and `processauthoring.*`.
 *
 * Returns `undefined` for tools whose scope is not known (logs, process
 * monitoring).
 */
const AREAS: ReadonlyArray<[prefix: string, area: string]> = [
  ['calm_analytics_list_providers', 'analytics.providers'],
  ['calm_analytics_', 'analytics'],
  ['calm_projects_', 'projects'],
  ['calm_tasks_', 'tasks'],
  ['calm_features_', 'features'],
  ['calm_documents_', 'documents'],
  ['calm_test_cases_', 'testcases'],
  ['calm_hierarchy_', 'processhierarchy'],
];

export function requiredScope(toolName: string): string | undefined {
  const match = AREAS.find(([prefix]) => toolName.startsWith(prefix));
  if (!match) return undefined;
  const verb = /_delete/.test(toolName)
    ? 'delete'
    : /_(create|update)/.test(toolName)
      ? 'write'
      : 'read';
  return `calm-api.${match[1]}.${verb}`;
}

/** The sentence appended to a 403 from `toolName`, if its scope is known. */
export function missingScopeHint(toolName: string): string | undefined {
  const scope = requiredScope(toolName);
  if (!scope) return undefined;
  return (
    `The service key probably lacks the permission ${scope}: add "$XSMASTERAPPNAME.${scope}" ` +
    'to the authorities of the SAP Cloud ALM API service instance and create a ' +
    'new service key (an update of an existing instance may not take effect).'
  );
}
