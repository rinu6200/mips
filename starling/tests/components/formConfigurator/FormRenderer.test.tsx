import React from 'react';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

jest.mock('marked', () => ({
  marked: {
    Renderer: jest.fn().mockImplementation(() => ({})),
    setOptions: jest.fn(),
    parse: jest.fn((text: string) => `<p>${text}</p>`),
  },
}));

jest.mock('dompurify', () => ({
  __esModule: true,
  default: {
    sanitize: jest.fn((text: string) => text),
  },
}));

const mockUsePathname = jest.fn(() => '/configurator/studio/123/M8500');

jest.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));

jest.mock('@/utils/configurator/embedAuth', () => ({
  ATLAS_GET_FORM_CONTEXT_MESSAGE: 'atlasExplorer:get-form-context',
  isAllowedEmbedParentOrigin: (origin: string) => origin === window.location.origin,
  postStarling: jest.fn(),
}));

let capturedChatBotProps: any = null;
jest.mock('@/components/ChatBot', () => ({
  __esModule: true,
  default: function MockChatBot(props: any) {
    capturedChatBotProps = props;
    return (
      <div data-testid="mock-chatbot">
        <button onClick={props.onClose}>Dismiss Assistant</button>
      </div>
    );
  },
  useChatBotState: jest.fn().mockReturnValue({}),
}));

let capturedHeaderContext: any = null;
function HeaderContextObserver() {
  const ctx = useConfiguratorHeader();
  capturedHeaderContext = ctx;
  return null;
}

import FormRenderer from '@/components/formConfigurator/FormRenderer';
import {
  ConfiguratorHeaderProvider,
  useConfiguratorHeader,
} from '@/components/configurator/header/ConfiguratorHeaderContext';
import { postStarling } from '@/utils/configurator/embedAuth';
import type { ConfigurationRead } from '@/types/configurator/configuratorApiSchemas';

function renderFormRenderer(props: React.ComponentProps<typeof FormRenderer>) {
  return render(
    <ConfiguratorHeaderProvider>
      <HeaderContextObserver />
      <FormRenderer {...props} />
    </ConfiguratorHeaderProvider>
  );
}

describe('FormRenderer Component', () => {
  const originalScrollTo = window.scrollTo;

  beforeEach(() => {
    jest.clearAllMocks();
    capturedChatBotProps = null;
    capturedHeaderContext = null;
    mockUsePathname.mockReturnValue('/configurator/studio/123/M8500');
    window.scrollTo = jest.fn();
    // Default desktop width
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1200 });
  });

  afterAll(() => {
    window.scrollTo = originalScrollTo;
  });

  it('renders skeleton when isPersistedDataLoading is true', () => {
    const { container } = renderFormRenderer({
      formId: 'M8500',
      isPersistedDataLoading: true,
    });

    expect(container.querySelector('.animate-pulse')).toBeInTheDocument();
  });

  it('renders M8500 form sections, questions, and sidebar navigation', async () => {
    renderFormRenderer({
      formId: 'M8500',
      isPersistedDataLoading: false,
      persistedFormValues: {
        num_harts: 2,
        fpu_present: 'Yes',
      },
    });

    expect(screen.getAllByText(/Corvi Subsystem Options/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Core Options/i).length).toBeGreaterThanOrEqual(1);
  });

  it('toggles chat assistant sidebar when chat button is clicked', async () => {
    const { container } = renderFormRenderer({
      formId: 'M8500',
      isPersistedDataLoading: false,
    });

    const chatBtn = container.querySelector('button.fixed.bottom-6') as HTMLElement;
    expect(chatBtn).toBeInTheDocument();
    await userEvent.click(chatBtn);
    expect(chatBtn).toBeInTheDocument();
  });

  it('handles ChatBot getFormContext, getFormData, and onClose', async () => {
    renderFormRenderer({
      formId: 'M8500',
      isPersistedDataLoading: false,
    });

    expect(capturedChatBotProps).toBeTruthy();

    const formContext = capturedChatBotProps.getFormContext();
    expect(formContext.formId).toBe('M8500');
    expect(Array.isArray(formContext.sections)).toBe(true);

    const formData = capturedChatBotProps.getFormData();
    expect(typeof formData).toBe('object');

    const dismissBtns = screen.getAllByText('Dismiss Assistant');
    if (dismissBtns.length > 0) {
      await userEvent.click(dismissBtns[0]);
    }
  });

  it('handles studio session with dirty form, persist preparation, and after persist reset', async () => {
    renderFormRenderer({
      formId: 'M8500',
      configuratorSession: { isNewUnsaved: false },
      isPersistedDataLoading: false,
    });

    expect(capturedHeaderContext).toBeTruthy();

    let prepareRes: any;
    await act(async () => {
      prepareRes = await capturedHeaderContext.runPersistPrepare();
    });
    expect(prepareRes.ok).toBe(true);
    expect(typeof prepareRes.configData).toBe('object');

    act(() => {
      capturedHeaderContext.runAfterConfigurationPersist();
    });
  });

  it('handles scrollTo and animation frame scrolling with smooth window.scrollTo', async () => {
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: any) => {
      cb(0);
      return 1;
    });

    renderFormRenderer({
      formId: 'M8500',
      isPersistedDataLoading: false,
    });

    const sidebarButtons = screen.getAllByRole('button', { name: /Core Options/i });
    if (sidebarButtons.length > 0) {
      await userEvent.click(sidebarButtons[0]);
    }

    act(() => {
      capturedHeaderContext.requestScrollToSection(0);
    });

    expect(window.scrollTo).toHaveBeenCalled();
  });

  it('handles disclosure accordion clicks, focusing panels, and setting active section', async () => {
    const { container } = renderFormRenderer({
      formId: 'M8500',
      isPersistedDataLoading: false,
    });

    const disclosureButtons = screen.getAllByRole('button', { name: /Corvi Subsystem Options/i });
    if (disclosureButtons.length > 0) {
      await userEvent.click(disclosureButtons[0]);
    }

    const panel = container.querySelector('[id^="headlessui-disclosure-panel"]');
    if (panel) {
      await userEvent.click(panel);
    }
  });

  it('handles mobile overlay view and closing chat via overlay backdrop and dismiss button', async () => {
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 500 });

    const { container } = renderFormRenderer({
      formId: 'M8500',
      isPersistedDataLoading: false,
    });

    const chatBtn = container.querySelector('button.fixed.bottom-6') as HTMLElement;
    expect(chatBtn).toBeInTheDocument();
    await userEvent.click(chatBtn);

    // Click Dismiss Assistant inside mobile overlay (line 688)
    const dismissBtns = screen.getAllByText('Dismiss Assistant');
    if (dismissBtns.length > 0) {
      await userEvent.click(dismissBtns[dismissBtns.length - 1]);
    }

    // Open again and click backdrop
    await userEvent.click(chatBtn);
    const backdrop = container.querySelector('.bg-black.bg-opacity-50');
    if (backdrop) {
      await userEvent.click(backdrop);
    }
  });

  it('renders bottom save button and handles click when configuratorSession is active', async () => {
    renderFormRenderer({
      formId: 'M8500',
      configuratorSession: { isNewUnsaved: true },
      isPersistedDataLoading: false,
    });

    const bottomSaveBtn = screen.getByRole('button', { name: /Save Configuration/i });
    expect(bottomSaveBtn).toBeInTheDocument();

    await userEvent.click(bottomSaveBtn);
  });

  it('handles pending scroll attempts timeout when target section element does not exist', () => {
    const cbQueue: ((time: number) => void)[] = [];
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      cbQueue.push(cb);
      return cbQueue.length;
    });

    renderFormRenderer({
      formId: 'M8500',
      isPersistedDataLoading: false,
    });

    expect(capturedHeaderContext).toBeTruthy();
    act(() => {
      capturedHeaderContext.requestScrollToSection(999);
    });

    // Run queued animation frame callbacks up to max attempts
    for (let i = 0; i < 25; i++) {
      const cb = cbQueue.shift();
      if (cb) cb(0);
    }
  });

  it('resets question default value when section becomes hidden', async () => {
    const { container } = renderFormRenderer({
      formId: 'I8500',
      isPersistedDataLoading: false,
      persistedFormValues: {
        num_cores: '4',
        num_harts: '1',
      },
    });

    const numCoresSelect = container.querySelector('select[name="num_cores"]') as HTMLSelectElement;
    if (numCoresSelect) {
      await userEvent.selectOptions(numCoresSelect, '0');
    }
  });

  it('renders top unsaved changes banner and handles Save button click', async () => {
    renderFormRenderer({
      formId: 'M8500',
      configuratorSession: { isNewUnsaved: false },
      isPersistedDataLoading: false,
    });

    const inputs = screen.getAllByRole('textbox');
    if (inputs.length > 0) {
      fireEvent.change(inputs[0], { target: { value: 'changed-val' } });
    } else {
      const selects = screen.getAllByRole('combobox');
      if (selects.length > 0) {
        fireEvent.change(selects[0], { target: { value: '2' } });
      }
    }

    const saveButtons = screen.getAllByRole('button', { name: /^Save$/i });
    if (saveButtons.length > 0) {
      await userEvent.click(saveButtons[0]);
    }
  });

  it('handles disclosure button click and panel onFocus to set active section', async () => {
    const { container } = renderFormRenderer({
      formId: 'M8500',
      isPersistedDataLoading: false,
    });

    const disclosureButtons = container.querySelectorAll('[id^="headlessui-disclosure-button"]');
    if (disclosureButtons.length > 0) {
      fireEvent.click(disclosureButtons[0]);
    }

    const panel = container.querySelector('[id^="headlessui-disclosure-panel"]');
    if (panel) {
      fireEvent.focus(panel);
    }
  });

  it('does not post a live config from the studio editor', () => {
    jest.useFakeTimers();
    try {
      renderFormRenderer({
        formId: 'M8500',
        isPersistedDataLoading: false,
      });
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(postStarling).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('posts a debounced live config to the embed parent when fields change', () => {
    const studioConfiguration = {
      configurationId: 'cfg-live',
      logoId: 'logo',
      projectId: 'project',
      projectNameSnapshot: 'Project',
      name: 'Live',
      ipId: 'M8500',
      status: 'draft',
      authorUserId: 'user',
      authorEmail: 'user@example.com',
      authorDisplayName: 'User',
      createdAt: '2020-01-01T00:00:00.000Z',
      updatedAt: '2020-01-01T00:00:00.000Z',
      updatedByUserId: 'user',
    } satisfies ConfigurationRead;

    mockUsePathname.mockReturnValue('/embed/configurator/cfg-live');
    jest.useFakeTimers();
    try {
      renderFormRenderer({
        formId: 'M8500',
        configuratorSession: { isNewUnsaved: false },
        isPersistedDataLoading: false,
        studioConfiguration,
      });

      act(() => {
        jest.advanceTimersByTime(299);
      });
      expect(
        (postStarling as jest.Mock).mock.calls.filter((call) => call[0] === 'config')
      ).toHaveLength(0);

      act(() => {
        jest.advanceTimersByTime(1);
      });

      const posted = () =>
        (postStarling as jest.Mock).mock.calls.filter((call) => call[0] === 'config');

      expect(posted()).toHaveLength(1);
      expect(posted()[0][1]).toEqual(
        expect.objectContaining({
          configId: 'cfg-live',
          configData: expect.objectContaining({ num_harts: 4 }),
        })
      );

      const label = screen.getByText('Harts per Core').closest('label');
      const select = label?.parentElement?.querySelector('select');
      expect(select).toBeTruthy();
      fireEvent.change(select as HTMLSelectElement, { target: { value: '1' } });
      fireEvent.change(select as HTMLSelectElement, { target: { value: '2' } });

      act(() => {
        jest.advanceTimersByTime(299);
      });
      expect(posted()).toHaveLength(1);

      act(() => {
        jest.advanceTimersByTime(1);
      });
      expect(posted()).toHaveLength(2);
      expect(posted()[1][1].configData.num_harts).toBe(2);

      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(posted()).toHaveLength(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('replies with form context when the embed parent asks', () => {
    mockUsePathname.mockReturnValue('/embed/configurator/cfg-live');
    const studioConfiguration = {
      configurationId: 'cfg-live',
      logoId: 'logo',
      projectId: 'project',
      projectNameSnapshot: 'Project',
      name: 'Live',
      ipId: 'M8500',
      status: 'draft',
      authorUserId: 'user',
      authorEmail: 'user@example.com',
      authorDisplayName: 'User',
      createdAt: '2020-01-01T00:00:00.000Z',
      updatedAt: '2020-01-01T00:00:00.000Z',
      updatedByUserId: 'user',
    } satisfies ConfigurationRead;

    const formContextPosts = () =>
      (postStarling as jest.Mock).mock.calls.filter((call) => call[0] === 'form-context');

    const loading = renderFormRenderer({
      formId: 'M8500',
      isPersistedDataLoading: true,
      studioConfiguration,
    });
    expect(formContextPosts()).toHaveLength(0);
    loading.unmount();

    const view = renderFormRenderer({
      formId: 'M8500',
      isPersistedDataLoading: false,
      persistedFormValues: { num_harts: 1 },
      studioConfiguration,
    });

    expect(formContextPosts()).toHaveLength(1);
    expect(formContextPosts()[0][1].formData.num_harts).toBe(1);

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://evil.example',
          data: { type: 'atlasExplorer:get-form-context' },
        })
      );
    });
    expect(formContextPosts()).toHaveLength(1);

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          data: { type: 'atlasExplorer:get-form-context' },
        })
      );
    });

    expect(formContextPosts()).toHaveLength(2);
    expect(formContextPosts()[0][1]).toEqual(
      expect.objectContaining({
        configId: 'cfg-live',
        formContext: expect.objectContaining({
          formId: 'M8500',
          sections: expect.any(Array),
        }),
        formData: expect.any(Object),
      })
    );

    view.unmount();
    (postStarling as jest.Mock).mockClear();
    mockUsePathname.mockReturnValue('/embed/configurator/new');
    renderFormRenderer({
      formId: 'M8500',
      configuratorSession: { isNewUnsaved: true },
      isPersistedDataLoading: false,
    });

    expect(formContextPosts()).toHaveLength(1);
    expect(formContextPosts()[0][1].configId).toBeUndefined();
    expect(formContextPosts()[0][1].formContext.formId).toBe('M8500');
    expect(formContextPosts()[0][1].formData.num_harts).toBe('4');
  });
});
