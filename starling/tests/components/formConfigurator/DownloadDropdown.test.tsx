import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import DownloadDropdown from '@/components/formConfigurator/DownloadDropdown';

describe('DownloadDropdown', () => {
  const mockExporter: any = {
    export: jest.fn((fmt: string) => `exported-${fmt}`),
  };
  const mockContext: any = {
    ipId: 'ip8527',
    formId: 'I8500',
    formSchema: { sections: [] },
    customerOrganization: 'Acme',
    projectName: 'Proj',
    configName: 'cfg1',
    ipBlock: 'Core',
  };

  it('exports and downloads YAML, JSON, CSV, and XML formats', () => {
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:test');
    URL.revokeObjectURL = jest.fn();

    render(
      <DownloadDropdown
        formData={{ a: 1 }}
        exportContext={mockContext}
        exporter={mockExporter}
      />
    );

    for (const label of ['YAML', 'JSON', 'CSV', 'XML']) {
      fireEvent.click(screen.getByRole('button', { name: /Download Configuration/i }));
      const menuItem = screen.getByText(label);
      fireEvent.click(menuItem);
      expect(mockExporter.export).toHaveBeenCalledWith(label.toLowerCase(), { a: 1 }, mockContext);
    }

    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  });
});

