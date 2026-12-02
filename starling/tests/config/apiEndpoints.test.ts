import { API_ENDPOINTS } from '@/config/api';

describe('API_ENDPOINTS config', () => {
  it('covers supported function-based endpoints in API_ENDPOINTS', () => {
    // line 25
    expect(API_ENDPOINTS.CHAT_CONFIGURATOR('prod')).toContain('/api/chat/configurator/prod');
    // line 29
    expect(API_ENDPOINTS.CONFIGURATOR_PROJECT('proj-1')).toContain('/api/configurator/projects/proj-1');
    // line 32
    expect(API_ENDPOINTS.CONFIGURATOR_CONFIGURATION('cfg-1')).toContain('cfg-1');
    // line 34
    expect(API_ENDPOINTS.CONFIGURATOR_CONFIGURATION_DUPLICATE('cfg-1')).toContain('duplicate');
    // line 44
    expect(API_ENDPOINTS.ADMIN_GROUP_NAME('grp-1')).toContain('grp-1');
    // lines 77-79
    expect(API_ENDPOINTS.GET_TICKET('TICK-1')).toContain('/api/tickets/TICK-1');
    expect(API_ENDPOINTS.UPDATE_TICKET('TICK-1')).toContain('/api/tickets/TICK-1');
    expect(API_ENDPOINTS.DELETE_TICKET('TICK-1')).toContain('/api/tickets/TICK-1');
    // line 82
    expect(API_ENDPOINTS.KB_VIEW_BY_ID('view-1')).toContain('view-1');
    // line 85
    expect(API_ENDPOINTS.ARTICLE_DETAILS('art-1')).toContain('art-1');
    // line 92
    expect(API_ENDPOINTS.FEATURE_FLAG('f1', 'dev')).toContain('/api/feature-flags/f1/dev');
    // line 102
    expect(API_ENDPOINTS.GET_NOTIFICATION_PREFERENCES('acc-1')).toContain('/api/notification-preferences/acc-1');
  });
});
