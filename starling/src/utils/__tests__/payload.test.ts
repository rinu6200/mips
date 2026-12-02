import { buildAccessRequestPayload } from '../payload';
import { FormState } from '../../types/accessRequestTypes';

describe('buildAccessRequestPayload', () => {
  const baseFormState: FormState = {
    companyInstitutionName: 'Acme',
    companyInstitutionWebsite: 'https://acme.com',
    product: 'Core MIPS',
    siteId: 'SITE-123',
    projectId: 'PROJ-999',
    accessDescription: 'Access request description',
    evaluateDescription: 'Evaluate details',
    otherDescription: 'Other details',
  };

  it('builds payload when hasSiteId === true with projectId', () => {
    const user = { email: 'test@example.com', displayName: 'Test User', title: 'Engineer' };
    const result = buildAccessRequestPayload(true, baseFormState, null, user);

    expect(result.hasSiteId).toBe(true);
    expect(result.siteId).toBe('SITE-123');
    expect(result.projectId).toBe('PROJ-999');
    expect(result.accessDescription).toBe('Access request description');
    expect(result.requester).toEqual({
      email: 'test@example.com',
      name: 'Test User',
      title: 'Engineer',
    });
  });

  it('builds payload when hasSiteId === true without projectId', () => {
    const formStateNoProj = { ...baseFormState, projectId: '   ' };
    const user = { user: { email: 'nested@example.com' }, name: 'Nested Name', jobTitle: 'Architect' };
    const result = buildAccessRequestPayload(true, formStateNoProj, null, user);

    expect(result.hasSiteId).toBe(true);
    expect(result.projectId).toBeUndefined();
    expect(result.requester).toEqual({
      email: 'nested@example.com',
      name: 'Nested Name',
      title: 'Architect',
    });
  });

  it('builds payload when hasSiteId === false and noSiteIdOption === "evaluate"', () => {
    const result = buildAccessRequestPayload(false, baseFormState, 'evaluate');

    expect(result.hasSiteId).toBe(false);
    expect(result.noSiteIdOption).toBe('evaluate');
    expect(result.evaluateDescription).toBe('Evaluate details');
    expect(result.otherDescription).toBeUndefined();
    expect(result.requester).toEqual({
      email: '',
      name: '',
      title: '',
    });
  });

  it('builds payload when hasSiteId === false and noSiteIdOption === "other"', () => {
    const result = buildAccessRequestPayload(false, baseFormState, 'other');

    expect(result.hasSiteId).toBe(false);
    expect(result.noSiteIdOption).toBe('other');
    expect(result.otherDescription).toBe('Other details');
    expect(result.evaluateDescription).toBeUndefined();
  });

  it('builds payload when hasSiteId is null', () => {
    const result = buildAccessRequestPayload(null, baseFormState, null);
    expect(result.hasSiteId).toBeNull();
    expect(result.siteId).toBeUndefined();
    expect(result.noSiteIdOption).toBeUndefined();
  });
});

