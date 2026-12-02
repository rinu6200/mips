import { IP_DELIVERABLES_SAMPLE_DATA } from '@/data/configurator/ipDeliverablesSampleData';

describe('ipDeliverablesSampleData', () => {
  it('exports sample deliverable rows with valid project IDs', () => {
    expect(IP_DELIVERABLES_SAMPLE_DATA.length).toBeGreaterThan(0);
    expect(IP_DELIVERABLES_SAMPLE_DATA[0].projectId).toBeDefined();
    expect(IP_DELIVERABLES_SAMPLE_DATA[0].status).toBe('Ready');
  });
});

