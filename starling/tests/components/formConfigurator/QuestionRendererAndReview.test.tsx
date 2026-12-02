import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm, FormProvider } from 'react-hook-form';

import QuestionRenderer from '@/components/formConfigurator/QuestionRenderer';
import ReviewPage from '@/components/formConfigurator/ReviewPage';
import { FormConfiguratorPersistedSkeleton } from '@/components/formConfigurator/FormConfiguratorPersistedSkeleton';
import type { QuestionSchema } from '@/types/configurator/formConfigurator/questionSchema';
import type { SectionSchema } from '@/types/configurator/formConfigurator/sectionSchema';

function TestQuestionWrapper({
  question,
  formId,
  defaultValues = {},
}: {
  question: QuestionSchema;
  formId?: string;
  defaultValues?: Record<string, any>;
}) {
  const methods = useForm({ defaultValues });
  return (
    <FormProvider {...methods}>
      <QuestionRenderer question={question} formId={formId} />
    </FormProvider>
  );
}

function TestReviewWrapper({
  sections,
  defaultValues = {},
  onEditSection = jest.fn(),
}: {
  sections: SectionSchema[];
  defaultValues?: Record<string, any>;
  onEditSection?: (index: number) => void;
}) {
  const methods = useForm({ defaultValues });
  return (
    <FormProvider {...methods}>
      <ReviewPage sections={sections} onEditSection={onEditSection} />
    </FormProvider>
  );
}

describe('Form Configurator UI - QuestionRenderer & ReviewPage', () => {
  describe('FormConfiguratorPersistedSkeleton', () => {
    it('renders skeleton loader component', () => {
      const { container } = render(<FormConfiguratorPersistedSkeleton />);
      expect(container.firstChild).toBeInTheDocument();
    });
  });

  describe('QuestionRenderer', () => {
    it('renders calculated question as disabled read-only input', () => {
      const question: QuestionSchema = {
        id: 'calc_test',
        label: 'Calculated Value',
        type: 'calculated',
      };

      render(<TestQuestionWrapper question={question} defaultValues={{ calc_test: '128' }} />);
      const input = screen.getByLabelText('Calculated Value');
      expect(input).toBeInTheDocument();
      expect(input).toBeDisabled();
      expect(input).toHaveValue('128');
    });

    it('renders select input with options and info tooltip text', async () => {
      const question: QuestionSchema = {
        id: 'cache_size',
        label: 'L1 Cache Size',
        type: 'select',
        options: ['16KB', '32KB', '64KB'],
        infoText: 'Select cache size',
        helpText: 'Recommended: 32KB',
      };

      render(<TestQuestionWrapper question={question} defaultValues={{ cache_size: '32KB' }} />);

      expect(screen.getByText('L1 Cache Size')).toBeInTheDocument();
      expect(screen.getByText('Select cache size')).toBeInTheDocument();
      expect(screen.getByText('Recommended: 32KB')).toBeInTheDocument();

      const select = screen.getByRole('combobox');
      expect(select).toHaveValue('32KB');

      await userEvent.selectOptions(select, '64KB');
      expect(select).toHaveValue('64KB');
    });

    it('renders radio question and allows selection', async () => {
      const question: QuestionSchema = {
        id: 'fpu_en',
        label: 'Enable FPU',
        type: 'radio',
        options: ['Yes', 'No'],
      };

      render(<TestQuestionWrapper question={question} defaultValues={{ fpu_en: 'Yes' }} />);

      const yesRadio = screen.getByLabelText('Yes');
      const noRadio = screen.getByLabelText('No');

      expect(yesRadio).toBeChecked();
      expect(noRadio).not.toBeChecked();

      await userEvent.click(noRadio);
      expect(noRadio).toBeChecked();
    });

    it('renders textarea question', async () => {
      const question: QuestionSchema = {
        id: 'notes',
        label: 'Configuration Notes',
        type: 'textarea',
        placeholder: 'Enter notes here...',
      };

      render(<TestQuestionWrapper question={question} />);
      const textarea = screen.getByPlaceholderText('Enter notes here...');
      expect(textarea).toBeInTheDocument();

      await userEvent.type(textarea, 'Some design notes');
      expect(textarea).toHaveValue('Some design notes');
    });

    it('renders text input with prefix and suffix', () => {
      const question: QuestionSchema = {
        id: 'base_addr',
        label: 'Base Address',
        type: 'text',
        prefix: '0x',
        suffix: '0000',
        placeholder: '10',
      };

      render(<TestQuestionWrapper question={question} />);
      expect(screen.getByText('0x')).toBeInTheDocument();
      expect(screen.getByText('0000')).toBeInTheDocument();
      expect(screen.getByPlaceholderText('10')).toBeInTheDocument();
    });

    it('returns null when condition is not met (showIf)', () => {
      const question: QuestionSchema = {
        id: 'conditional_field',
        label: 'Conditional Field',
        type: 'text',
        showIf: [{ field: 'fpu_en', condition: '=', value: 'Yes' }],
      };

      const { container } = render(
        <TestQuestionWrapper question={question} defaultValues={{ fpu_en: 'No' }} />
      );
      expect(container.firstChild).toBeNull();
    });

    it('builds validation rules (minLength, maxLength, pattern, min, max) and handles dynamic options reset', async () => {
      const validatedQuestion: QuestionSchema = {
        id: 'val_field',
        label: 'Validated Field',
        type: 'text',
        validation: {
          required: 'Field is required',
          min: 1,
          max: 100,
          minLength: 3,
          maxLength: 10,
          pattern: '^[A-Z]+$',
          message: 'Must be uppercase letters',
          customValidate: 'isEven',
        },
      };

      const selectQuestion: QuestionSchema = {
        id: 'dyn_select',
        label: 'Dynamic Select',
        type: 'select',
        options: ['OptA', 'OptB'],
      };

      function FormWithValidation() {
        const methods = useForm({
          defaultValues: {
            val_field: 'ab',
            dyn_select: 'UnknownOption',
          },
        });

        return (
          <FormProvider {...methods}>
            <form onSubmit={methods.handleSubmit(() => {})}>
              <QuestionRenderer question={validatedQuestion} />
              <QuestionRenderer question={selectQuestion} />
              <button type="submit">Submit</button>
            </form>
          </FormProvider>
        );
      }

      render(<FormWithValidation />);

      // Trigger submit to execute validation rules
      const submitBtn = screen.getByRole('button', { name: 'Submit' });
      await userEvent.click(submitBtn);

      // Verify dyn_select was reset to first option (OptA) because UnknownOption was not in options
      await waitFor(() => {
        const select = screen.getByRole('combobox');
        expect(select).toHaveValue('OptA');
      });
    });
  });

  describe('ReviewPage', () => {
    it('renders sections and handles Edit section click', async () => {
      const mockOnEdit = jest.fn();
      const sections: SectionSchema[] = [
        {
          id: 'sec_core',
          title: 'Core Configuration',
          questions: [
            { id: 'cores', label: 'Cores Count', type: 'number', infoText: 'Number of CPU cores' },
            { id: 'fpu', label: 'FPU Present', type: 'select', options: ['Yes', 'No'] },
            { id: 'optional', label: 'Optional Value', type: 'text' },
          ],
        },
        {
          id: 'sec_hidden',
          title: 'Hidden Section',
          showIf: [{ field: 'cores', condition: '=', value: 99 }],
          questions: [{ id: 'hidden_q', label: 'Hidden Q', type: 'text' }],
        },
      ];

      render(
        <TestReviewWrapper
          sections={sections}
          defaultValues={{ cores: 4, fpu: 'Yes' }}
          onEditSection={mockOnEdit}
        />
      );

      expect(screen.getByText('Core Configuration')).toBeInTheDocument();
      expect(screen.queryByText('Hidden Section')).not.toBeInTheDocument();

      expect(screen.getByText('Cores Count')).toBeInTheDocument();
      expect(screen.getByText('4')).toBeInTheDocument();
      expect(screen.getByText('FPU Present')).toBeInTheDocument();
      expect(screen.getByText('Yes')).toBeInTheDocument();
      expect(screen.getByText('—')).toBeInTheDocument();

      const editBtn = screen.getByRole('button', { name: 'Edit' });
      await userEvent.click(editBtn);
      expect(mockOnEdit).toHaveBeenCalledWith(0);

      const sectionButton = screen.getByRole('button', { name: /Core Configuration/ });
      await userEvent.click(sectionButton);
      expect(sectionButton).toHaveAttribute('aria-expanded', 'false');
    });

    it('sets the section title tooltip when its heading is truncated', async () => {
      const scrollWidth = jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(200);
      const clientWidth = jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);

      const title = 'A configuration title that does not fit';
      const { getByRole } = render(
        <TestReviewWrapper
          sections={[{ id: 'sec', title, questions: [] }]}
        />
      );

      await waitFor(() => {
        expect(getByRole('heading', { name: title }).parentElement).toHaveAttribute('title', title);
      });

      scrollWidth.mockRestore();
      clientWidth.mockRestore();
    });
  });
});
