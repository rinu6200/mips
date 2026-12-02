import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  CustomerStatusInfoIcon,
  getCustomerStatusExplanation,
  getCustomerStatusExplanationText,
} from '@/components/tickets/CustomerStatusInfoIcon';

describe('CustomerStatusInfoIcon', () => {
  it('explains waiting statuses and their variants', () => {
    const waitingForCustomer = "The Customer Success Team has asked a question and needs the customer's response before proceeding.";
    const waitingForAck = "The Customer Success Team believes the issue is resolved and is waiting for the customer's confirmation before closing the case.";

    expect(getCustomerStatusExplanation('Waiting for Customer')).toBe(waitingForCustomer);
    expect(getCustomerStatusExplanation('Waiting on Customer')).toBe(waitingForCustomer);
    expect(getCustomerStatusExplanation('Waiting for Customer Ack')).toBe(waitingForAck);
    expect(getCustomerStatusExplanation('Waiting on Customer Ack')).toBe(waitingForAck);
    expect(getCustomerStatusExplanation('  WAITING FOR CUSTOMER  ')).toBe(waitingForCustomer);
    expect(getCustomerStatusExplanation('WAITING FOR CUSTOMER ACK')).toBe(waitingForAck);
  });

  it('explains standard support statuses', () => {
    expect(getCustomerStatusExplanationText('New')).toContain('awaiting initial review');
    expect(getCustomerStatusExplanationText('Open')).toContain('queued for investigation');
    expect(getCustomerStatusExplanationText('In Progress')).toContain('actively investigating');
    expect(getCustomerStatusExplanationText('Waiting on Engineering')).toContain('escalated to internal engineering');
    expect(getCustomerStatusExplanationText('Reopened')).toContain('reopened');
    expect(getCustomerStatusExplanationText('Resolved')).toContain('provided a resolution');
    expect(getCustomerStatusExplanationText('Fixed')).toContain('provided a fix');
    expect(getCustomerStatusExplanationText('Closed')).toContain('resolved and closed');
    expect(getCustomerStatusExplanationText('Declined')).toContain('reviewed and declined');
  });

  it('returns undefined for empty or unsupported statuses', () => {
    expect(getCustomerStatusExplanation(null)).toBeUndefined();
    expect(getCustomerStatusExplanation(undefined)).toBeUndefined();
    expect(getCustomerStatusExplanation('')).toBeUndefined();
    expect(getCustomerStatusExplanation('Unsupported status')).toBeUndefined();
  });

  it('renders no icon for an unsupported status', () => {
    const { container } = render(<CustomerStatusInfoIcon status="Unsupported status" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders the icon with wrapper classes and prevents parent event propagation', () => {
    const parentClick = jest.fn();
    const parentMouseDown = jest.fn();
    const { container } = render(
      <div onClick={parentClick} onMouseDown={parentMouseDown}>
        <CustomerStatusInfoIcon
          status="Waiting for Customer"
          wrapperClassName="md:hidden md:group-hover:inline-flex"
        />
      </div>
    );

    const icon = screen.getByLabelText('What Waiting for Customer means');
    const wrapper = container.querySelector('.md\\:hidden');
    expect(wrapper).toHaveClass('md:group-hover:inline-flex');
    expect(wrapper).toHaveClass('inline-flex');

    fireEvent.click(icon);
    fireEvent.mouseDown(icon);
    expect(parentClick).not.toHaveBeenCalled();
    expect(parentMouseDown).not.toHaveBeenCalled();
  });

  it('shows and hides the tooltip on hover for waiting statuses', async () => {
    render(<CustomerStatusInfoIcon status="Waiting for Customer" />);
    const trigger = screen.getByLabelText('What Waiting for Customer means');
    const explanation = "The Customer Success Team has asked a question and needs the customer's response before proceeding.";

    fireEvent.mouseEnter(trigger);
    expect(await screen.findByText(explanation)).toBeInTheDocument();

    fireEvent.mouseLeave(trigger);
    await waitFor(() => {
      expect(screen.queryByText(explanation)).not.toBeInTheDocument();
    });
  });

  it('shows tooltips for acknowledgment and active statuses', async () => {
    const ack = "The Customer Success Team believes the issue is resolved and is waiting for the customer's confirmation before closing the case.";
    const active = 'The Customer Success Team is actively investigating the issue and working toward a resolution.';

    const { unmount } = render(<CustomerStatusInfoIcon status="Waiting for Customer Ack" />);
    fireEvent.mouseEnter(screen.getByLabelText('What Waiting for Customer Ack means'));
    expect(await screen.findByText(ack)).toBeInTheDocument();

    unmount();
    render(<CustomerStatusInfoIcon status="In Progress" />);
    fireEvent.mouseEnter(screen.getByLabelText('What In Progress means'));
    expect(await screen.findByText(/actively investigating the issue/)).toBeInTheDocument();
    await waitFor(() => {
      expect(document.querySelector('[style*="position: fixed"]')).toHaveTextContent(active);
    });
  });
});
