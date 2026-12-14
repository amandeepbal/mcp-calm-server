import { CalmApiError } from '@mcp-abap-adt/calm-client';
import { withScopeHint } from '../../../registry/CalmToolRegistry';
import {
  CalmToolError,
  mapCalmErrorForTool,
  missingScopeHint,
  requiredScope,
} from '../../../utils';

describe('requiredScope', () => {
  test.each([
    ['calm_hierarchy_list', 'calm-api.processhierarchy.read'],
    ['calm_hierarchy_get_with_children', 'calm-api.processhierarchy.read'],
    ['calm_hierarchy_update_node', 'calm-api.processhierarchy.write'],
    ['calm_hierarchy_delete_node', 'calm-api.processhierarchy.delete'],
    ['calm_tasks_list', 'calm-api.tasks.read'],
    ['calm_tasks_create_comment', 'calm-api.tasks.write'],
    ['calm_features_create_external_reference', 'calm-api.features.write'],
    ['calm_test_cases_list_actions', 'calm-api.testcases.read'],
    ['calm_analytics_list_providers', 'calm-api.analytics.providers.read'],
    ['calm_analytics_query', 'calm-api.analytics.read'],
    ['calm_projects_get_program', 'calm-api.projects.read'],
    ['calm_documents_delete', 'calm-api.documents.delete'],
  ])('%s needs %s', (tool, scope) => {
    expect(requiredScope(tool)).toBe(scope);
  });

  test('unknown areas have no scope', () => {
    expect(requiredScope('calm_logs_get')).toBeUndefined();
    expect(
      requiredScope('calm_process_monitoring_list_processes'),
    ).toBeUndefined();
    expect(missingScopeHint('calm_logs_get')).toBeUndefined();
  });

  test('the hint names the authorities entry to add', () => {
    expect(missingScopeHint('calm_hierarchy_list')).toContain(
      '"$XSMASTERAPPNAME.calm-api.processhierarchy.read"',
    );
  });
});

describe('withScopeHint', () => {
  const forbidden = () =>
    mapCalmErrorForTool(CalmApiError.fromHttp(403, '{"message":"Forbidden"}'));

  test('adds the missing permission to a 403', () => {
    const err = withScopeHint('calm_hierarchy_list', forbidden());
    expect(err).toBeInstanceOf(CalmToolError);
    expect(err).toMatchObject({ code: 'HTTP_ERROR', status: 403 });
    expect((err as Error).message).toMatch(
      /HTTP 403.*calm-api\.processhierarchy\.read/,
    );
  });

  test('leaves other statuses, unknown tools and foreign errors alone', () => {
    const notFound = mapCalmErrorForTool(CalmApiError.fromHttp(404, 'nope'));
    expect(withScopeHint('calm_hierarchy_list', notFound)).toBe(notFound);
    const f = forbidden();
    expect(withScopeHint('calm_logs_get', f)).toBe(f);
    const plain = new Error('boom');
    expect(withScopeHint('calm_tasks_list', plain)).toBe(plain);
  });
});
