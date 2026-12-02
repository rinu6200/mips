import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  UserInfoCard,
  StepIndicator,
  StepFooter,
  AccessTextarea,
  EvaluateOptionCard,
  OtherOptionCard,
  DetailsSection,
  SuccessState,
} from '@/components/dashboard/access-request/components/SharedUI';

describe('AccessRequest SharedUI', () => {
  it('renders UserInfoCard, handles input changes and website error', () => {
    const onName = jest.fn();
    const onWeb = jest.fn();
    render(
      <UserInfoCard
        user={{ username: 'alice@acme.com' }}
        companyInstitutionName="Acme"
        companyInstitutionWebsite="not a valid url!!!"
        onCompanyInstitutionNameChange={onName}
        onCompanyInstitutionWebsiteChange={onWeb}
      />
    );
    expect(screen.getByText('alice@acme.com')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Enter company or institution name'), {
      target: { value: 'Acme Updated' },
    });
    expect(onName).toHaveBeenCalledWith('Acme Updated');
    fireEvent.change(screen.getByPlaceholderText('www.example.com'), {
      target: { value: 'https://acme.com' },
    });
    expect(onWeb).toHaveBeenCalledWith('https://acme.com');
  });

  it('renders StepIndicator and StepFooter and handles interactions', () => {
    const onStepClick = jest.fn();
    const onBack = jest.fn();
    const onSubmit = jest.fn();

    render(
      <>
        <StepIndicator step={2} isSuccess={false} hasSiteId={false} onStepClick={onStepClick} />
        <StepFooter onBack={onBack} onSubmit={onSubmit} />
      </>
    );

    expect(screen.getByText('No Site ID')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('step-item-1'));
    expect(onStepClick).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByTestId('step-item-3'));
    expect(onStepClick).not.toHaveBeenCalledWith(3);

    fireEvent.click(screen.getByText('Back'));
    expect(onBack).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('submit-button'));
    expect(onSubmit).toHaveBeenCalled();
  });

  it('renders AccessTextarea, EvaluateOptionCard, OtherOptionCard, DetailsSection, and SuccessState', () => {
    const onEvalToggle = jest.fn();
    const onEvalChange = jest.fn();
    const onProdChange = jest.fn();
    const onOtherToggle = jest.fn();
    const onOtherChange = jest.fn();
    const onUpdateForm = jest.fn();
    const onClose = jest.fn();

    render(
      <>
        <AccessTextarea
          label="Notes"
          description="optional"
          value="abc"
          onChange={jest.fn()}
          placeholder="Type notes"
        />
        <EvaluateOptionCard
          isSelected={true}
          onToggle={onEvalToggle}
          value="Eval reason"
          onChange={onEvalChange}
          selectedProduct=""
          onProductChange={onProdChange}
        />
        <OtherOptionCard
          isSelected={true}
          onToggle={onOtherToggle}
          value="Other reason"
          onChange={onOtherChange}
        />
        <DetailsSection
          user={null}
          formState={{
            companyInstitutionName: 'Co',
            companyInstitutionWebsite: 'https://co.com',
          } as any}
          updateFormState={onUpdateForm}
        />
        <SuccessState onClose={onClose} ticketId="TCK-55" isEvalLicense={true} />
        <SuccessState onClose={onClose} ticketId={null} isEvalLicense={false} />
      </>
    );

    const evalCard = screen.getByTestId('option-evaluate');
    fireEvent.keyDown(evalCard, { key: 'Enter' });
    fireEvent.keyDown(evalCard, { key: ' ' });
    expect(onEvalToggle).toHaveBeenCalledTimes(2);

    const otherCard = screen.getByTestId('option-other');
    fireEvent.keyDown(otherCard, { key: 'Enter' });
    fireEvent.keyDown(otherCard, { key: ' ' });
    expect(onOtherToggle).toHaveBeenCalledTimes(2);

    const evalTextarea = screen.getByPlaceholderText(/evaluating the MIPS 17200/i);
    fireEvent.click(evalTextarea);
    fireEvent.keyDown(evalTextarea, { key: 'Enter' });
    fireEvent.change(evalTextarea, { target: { value: 'New eval' } });
    expect(onEvalChange).toHaveBeenCalledWith('New eval');

    const otherTextarea = screen.getByPlaceholderText(/Please describe what you are trying to access/i);
    fireEvent.click(otherTextarea);
    fireEvent.keyDown(otherTextarea, { key: 'Enter' });
    fireEvent.change(otherTextarea, { target: { value: 'New other' } });
    expect(onOtherChange).toHaveBeenCalledWith('New other');

    fireEvent.change(screen.getAllByPlaceholderText('Enter company or institution name')[0], {
      target: { value: 'New Co' },
    });
    expect(onUpdateForm).toHaveBeenCalledWith('companyInstitutionName', 'New Co');

    fireEvent.change(screen.getAllByPlaceholderText('www.example.com')[0], {
      target: { value: 'https://newco.com' },
    });
    expect(onUpdateForm).toHaveBeenCalledWith('companyInstitutionWebsite', 'https://newco.com');

    expect(screen.getByText('TCK-55')).toBeInTheDocument();
    expect(screen.getByText('Generating...')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Done' })[0]);
    expect(onClose).toHaveBeenCalled();
  });
});

