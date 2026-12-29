import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DvSubmissionTab } from '@/components/configurator/dv/DvSubmissionTab';

const mockRunPersistPrepare = jest.fn();

jest.mock('@/components/configurator/header/ConfiguratorHeaderContext', () => ({
  useConfiguratorHeader: () => ({
    runPersistPrepare: mockRunPersistPrepare,
    config: { title: 'My Config', logoId: 'logo-1' },
  }),
}));

jest.mock('@/components/configurator/ConfiguratorSkeleton', () => ({
  ConfiguratorPanelSkeleton: ({ label }: any) => <div data-testid="skeleton">{label}</div>,
}));

jest.mock('@/components/formConfigurator/SuccessDialog', () => ({
  __esModule: true,
  default: ({ open, formName, onClose }: any) =>
    open ? (
      <div data-testid="success-dialog">
        <span>{formName}</span>
        <button onClick={onClose}>Close Success</button>
      </div>
    ) : null,
}));

jest.mock('@/components/configurator/dv/DvConfigReviewPanel', () => ({
  DvConfigReviewPanel: ({ onEditSection, onSubmit, submitting }: any) => (
    <div data-testid="review-panel">
      <button onClick={() => onEditSection(2)}>Edit Section 2</button>
      <button onClick={onSubmit} disabled={submitting}>
        Submit DV
      </button>
    </div>
  ),
}));

const mockBuildDv = jest.fn((..._args: unknown[]) => ({ dv: true }));
jest.mock('@/utils/configurator/ipSocLookup', () => ({
  hasFormConfiguratorModule: (id: string) => id === 'I8500',
  getIpSocDisplayNameFromIpId: (id: string) => `${id} Label`,
  formRegistry: {
    I8500: {
      form: { id: 'I8500' },
      exporter: {
        buildDesignVerificationObject: (...args: any[]) => mockBuildDv(...args),
      },
    },
  },
}));

jest.mock('@/utils/formConfigurator/exportContext', () => ({
  buildExportContextFromConfiguration: jest.fn(() => ({ ctx: true })),
}));

describe('DvSubmissionTab', () => {
  const studioConfig: any = {
    configurationId: 'cfg-1',
    name: 'My Config',
    ipId: 'I8500',
    configData: {},
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns null when inactive', () => {
    const { container } = render(
      <DvSubmissionTab ipId="I8500" formId="I8500" studioConfiguration={studioConfig} isActive={false} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('shows validation error when runPersistPrepare fails on load', async () => {
    mockRunPersistPrepare.mockResolvedValueOnce({ ok: false });

    render(
      <DvSubmissionTab ipId="I8500" formId="I8500" studioConfiguration={studioConfig} isActive={true} />
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Fix validation errors in the IP Config Editor/i
    );
  });

  it('shows empty config error when configData is empty', async () => {
    mockRunPersistPrepare.mockResolvedValueOnce({ ok: true, configData: {} });

    render(
      <DvSubmissionTab ipId="I8500" formId="I8500" studioConfiguration={studioConfig} isActive={true} />
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /No configuration data is available/i
    );
  });

  it('loads config, edits section, submits DV, and opens/closes SuccessDialog', async () => {
    const onEditConfigSection = jest.fn();
    mockRunPersistPrepare
      .mockResolvedValueOnce({ ok: true, configData: { cores: 4 } })
      .mockResolvedValueOnce({ ok: true, formValues: { cores: 4 } });

    render(
      <DvSubmissionTab
        ipId="I8500"
        formId="I8500"
        studioConfiguration={studioConfig}
        isActive={true}
        onEditConfigSection={onEditConfigSection}
      />
    );

    const reviewPanel = await screen.findByTestId('review-panel');
    expect(reviewPanel).toBeInTheDocument();

    fireEvent.click(screen.getByText('Edit Section 2'));
    expect(onEditConfigSection).toHaveBeenCalledWith(2);

    fireEvent.click(screen.getByText('Submit DV'));
    await waitFor(() => {
      expect(mockBuildDv).toHaveBeenCalled();
      expect(screen.getByTestId('success-dialog')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Close Success'));
    expect(screen.queryByTestId('success-dialog')).not.toBeInTheDocument();
  });

  it('shows validation error if submit prepare fails, and fallback message for unknown IP', async () => {
    mockRunPersistPrepare
      .mockResolvedValueOnce({ ok: true, configData: { cores: 4 } })
      .mockResolvedValueOnce({ ok: false });

    render(
      <DvSubmissionTab ipId="I8500" formId="I8500" studioConfiguration={studioConfig} isActive={true} />
    );

    await screen.findByTestId('review-panel');
    fireEvent.click(screen.getByText('Submit DV'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Fix validation errors/i);

    mockRunPersistPrepare.mockResolvedValueOnce({ ok: true, configData: { cores: 4 } });
    render(
      <DvSubmissionTab ipId="UNKNOWN" formId="unknown" studioConfiguration={studioConfig} isActive={true} />
    );
    expect(
      await screen.findByText('Configuration preview is not available for this IP.')
    ).toBeInTheDocument();
  });
});

