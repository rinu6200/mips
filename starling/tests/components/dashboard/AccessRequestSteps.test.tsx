import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Step1SiteID } from '@/components/dashboard/access-request/steps/Step1SiteID';
import { Step2NoSiteId } from '@/components/dashboard/access-request/steps/Step2NoSiteId';
import { Step2WithDetails } from '@/components/dashboard/access-request/steps/Step2WithDetails';
import type { FormState } from '@/types/accessRequestTypes';

const initialFormState: FormState = {
  companyInstitutionName: 'Acme Corp',
  companyInstitutionWebsite: 'https://acme.com',
  siteId: '',
  projectId: '',
  accessDescription: '',
  evaluateDescription: '',
  otherDescription: '',
};

const mockUser = {
  name: 'Jane Doe',
  email: 'jane@acme.com',
  company: 'Acme Corp',
};

describe('Access Request Step Components', () => {
  describe('Step1SiteID', () => {
    it('renders Site ID question and triggers selection callback', async () => {
      const mockSelect = jest.fn();
      render(<Step1SiteID hasSiteId={null} onSelect={mockSelect} />);

      expect(screen.getByText(/Do you have a Site ID\?/i)).toBeInTheDocument();

      const yesBtn = screen.getByTestId('siteid-yes');
      const noBtn = screen.getByTestId('siteid-no');

      await userEvent.click(yesBtn);
      expect(mockSelect).toHaveBeenCalledWith(true);

      await userEvent.click(noBtn);
      expect(mockSelect).toHaveBeenCalledWith(false);
    });

    it('highlights selected option when hasSiteId is true', () => {
      render(<Step1SiteID hasSiteId={true} onSelect={jest.fn()} />);
      const yesBtn = screen.getByTestId('siteid-yes');
      expect(yesBtn).toHaveClass('border-green-500');
    });
  });

  describe('Step2NoSiteId', () => {
    it('renders evaluation / other options and back/submit buttons', async () => {
      const mockSelectOption = jest.fn();
      const mockUpdateState = jest.fn();
      const mockBack = jest.fn();
      const mockSubmit = jest.fn();

      render(
        <Step2NoSiteId
          user={mockUser}
          noSiteIdOption="evaluate"
          onSelectOption={mockSelectOption}
          formState={initialFormState}
          updateFormState={mockUpdateState}
          onBack={mockBack}
          onSubmit={mockSubmit}
          isSubmitting={false}
          disableSubmit={false}
        />
      );

      expect(screen.getByText(/What are you looking to do\?/i)).toBeInTheDocument();

      const backBtn = screen.getByRole('button', { name: /Back/i });
      await userEvent.click(backBtn);
      expect(mockBack).toHaveBeenCalled();

      const submitBtn = screen.getByRole('button', { name: /Submit Request/i });
      await userEvent.click(submitBtn);
      expect(mockSubmit).toHaveBeenCalled();
    });

    it('handles toggling and input changes for evaluate and other options', async () => {
      const mockSelectOption = jest.fn();
      const mockUpdateState = jest.fn();
      const { rerender } = render(
        <Step2NoSiteId
          user={mockUser}
          noSiteIdOption="evaluate"
          onSelectOption={mockSelectOption}
          formState={initialFormState}
          updateFormState={mockUpdateState}
          onBack={jest.fn()}
          onSubmit={jest.fn()}
          isSubmitting={false}
          disableSubmit={false}
        />
      );

      // onToggle evaluate when selected -> calls onSelectOption(null)
      const evalCard = screen.getByTestId('option-evaluate');
      await userEvent.click(evalCard);
      expect(mockSelectOption).toHaveBeenCalledWith(null);

      // evaluate description change
      const evalInput = screen.getByPlaceholderText(/evaluating the MIPS 17200/i);
      await userEvent.type(evalInput, 'A');
      expect(mockUpdateState).toHaveBeenCalledWith('evaluateDescription', 'A');

      // product change
      const selectBtns = screen.getAllByRole('button');
      const selectBtn = selectBtns.find(b => b.tagName === 'BUTTON');
      if (selectBtn) {
        await userEvent.click(selectBtn);
        const productOption = await screen.findByRole('button', { name: /ASIP Programmer for CoolFlux DSP \(NXP\) \(C166-0\)/i });
        await userEvent.click(productOption);
        expect(mockUpdateState).toHaveBeenCalledWith('product', 'ASIP Programmer for CoolFlux DSP (NXP) (C166-0)');
      }

      // product change - let's render select or test onChange
      rerender(
        <Step2NoSiteId
          user={mockUser}
          noSiteIdOption="other"
          onSelectOption={mockSelectOption}
          formState={initialFormState}
          updateFormState={mockUpdateState}
          onBack={jest.fn()}
          onSubmit={jest.fn()}
          isSubmitting={false}
          disableSubmit={false}
        />
      );

      // onToggle other when selected -> calls onSelectOption(null)
      const otherCard = screen.getByTestId('option-other');
      await userEvent.click(otherCard);
      expect(mockSelectOption).toHaveBeenCalledWith(null);

      // other description change
      const otherInput = screen.getByPlaceholderText(/Please describe what you are trying to access/i);
      await userEvent.type(otherInput, 'B');
      expect(mockUpdateState).toHaveBeenCalledWith('otherDescription', 'B');

      // rerender with null option -> clicking evaluate calls onSelectOption("evaluate")
      rerender(
        <Step2NoSiteId
          user={mockUser}
          noSiteIdOption={null}
          onSelectOption={mockSelectOption}
          formState={initialFormState}
          updateFormState={mockUpdateState}
          onBack={jest.fn()}
          onSubmit={jest.fn()}
          isSubmitting={false}
          disableSubmit={false}
        />
      );
      await userEvent.click(evalCard);
      expect(mockSelectOption).toHaveBeenCalledWith('evaluate');

      await userEvent.click(otherCard);
      expect(mockSelectOption).toHaveBeenCalledWith('other');
    });
  });

  describe('Step2WithDetails', () => {
    it('renders Site ID and Project ID inputs and updates form state', async () => {
      const mockUpdateState = jest.fn();
      const mockBack = jest.fn();
      const mockSubmit = jest.fn();

      render(
        <Step2WithDetails
          user={mockUser}
          formState={initialFormState}
          updateFormState={mockUpdateState}
          onBack={mockBack}
          onSubmit={mockSubmit}
          isSubmitting={false}
          disableSubmit={false}
        />
      );

      const siteIdInput = screen.getByPlaceholderText(/e\.g\. SITE-00123/i);
      await userEvent.type(siteIdInput, 'S');
      expect(mockUpdateState).toHaveBeenCalledWith('siteId', 'S');

      const projIdInput = screen.getByPlaceholderText(/e\.g\. PROJ-00123/i);
      await userEvent.type(projIdInput, 'P');
      expect(mockUpdateState).toHaveBeenCalledWith('projectId', 'P');

      const nameInput = screen.getByPlaceholderText('Enter company or institution name');
      await userEvent.type(nameInput, 'X');
      expect(mockUpdateState).toHaveBeenCalledWith('companyInstitutionName', 'Acme CorpX');

      const webInput = screen.getByPlaceholderText('www.example.com');
      await userEvent.type(webInput, 'Y');
      expect(mockUpdateState).toHaveBeenCalledWith('companyInstitutionWebsite', 'https://acme.comY');

      const accessDesc = screen.getByPlaceholderText(/Please describe what you are trying to access/i);
      await userEvent.type(accessDesc, 'Z');
      expect(mockUpdateState).toHaveBeenCalledWith('accessDescription', 'Z');
    });
  });
});

