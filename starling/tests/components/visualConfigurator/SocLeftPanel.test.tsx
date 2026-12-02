import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import SocLeftPanel from '../../../src/components/visualConfigurator/SocLeftPanel';
import type { UiSubsystem } from '../../../src/components/visualConfigurator/adapter';

jest.mock('lucide-react', () => ({
    ArrowLeft: (props: any) => <span data-testid="arrow-left" {...props} />,
}));

const sampleSubsystems: UiSubsystem[] = [
    {
        id: 'sub-1',
        name: 'CPU Subsystem',
        ips: [
            { id: 'ip-1', name: 'Core 0', disabled: false },
            { id: 'ip-2', name: 'Core 1', disabled: true },
        ],
    },
    {
        id: 'sub-2',
        name: 'Memory Subsystem',
        ips: [
            { id: 'ip-3', name: 'DDR5 Controller', disabled: false },
        ],
    },
];

describe('SocLeftPanel', () => {
    it('renders empty subsystems state without crashing', () => {
        render(<SocLeftPanel formName="Empty SoC" subsystems={[]} />);
        expect(screen.getByText('Empty SoC')).toBeInTheDocument();
        expect(screen.getByText('Back to Customer Portal')).toHaveAttribute('href', '/dashboard');
    });

    it('initializes first subsystem open and toggles subsystems and selects subsystem', () => {
        const onSelectSubsystem = jest.fn();
        const onExport = jest.fn();

        render(
            <SocLeftPanel
                formName="Atlas SoC"
                subsystems={sampleSubsystems}
                onExport={onExport}
                onSelectSubsystem={onSelectSubsystem}
            />
        );

        // Export button
        fireEvent.click(screen.getByRole('button', { name: 'Open in Atlas Explorer Dev Kit' }));
        expect(onExport).toHaveBeenCalledTimes(1);

        // First subsystem is initially open (Collapse subsystem), second is closed (Expand subsystem)
        expect(screen.getByRole('button', { name: 'Collapse subsystem' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Expand subsystem' })).toBeInTheDocument();

        // Toggle first subsystem closed
        fireEvent.click(screen.getByRole('button', { name: 'Collapse subsystem' }));
        expect(screen.getAllByRole('button', { name: 'Expand subsystem' })).toHaveLength(2);

        // Clicking subsystem title opens it and calls onSelectSubsystem
        fireEvent.click(screen.getByRole('button', { name: 'Memory Subsystem' }));
        expect(onSelectSubsystem).toHaveBeenCalledWith('sub-2');
        expect(screen.getByRole('button', { name: 'Collapse subsystem' })).toBeInTheDocument();
    });

    it('handles hover, selection, context menu, and click events on subsystems and IPs', () => {
        const onHoverChange = jest.fn();
        const onSelectIp = jest.fn();
        const onToggleIpDisabled = jest.fn();

        const { rerender } = render(
            <SocLeftPanel
                formName="Atlas SoC"
                subsystems={sampleSubsystems}
                hovered={{ subsystemId: 'sub-1' }}
                selected={{ subsystemId: 'sub-1', ipId: 'ip-2' }}
                onHoverChange={onHoverChange}
                onSelectIp={onSelectIp}
                onToggleIpDisabled={onToggleIpDisabled}
            />
        );

        // Subsystem row hover/unhover
        const subTitle = screen.getByRole('button', { name: 'CPU Subsystem' });
        const subRow = subTitle.closest('div.rounded')!;
        expect(subRow).toHaveClass('bg-neutral-100');

        fireEvent.mouseEnter(subRow);
        expect(onHoverChange).toHaveBeenCalledWith({ subsystemId: 'sub-1' });
        fireEvent.mouseLeave(subRow);
        expect(onHoverChange).toHaveBeenCalledWith(null);

        // IP hover/unhover, click, contextmenu
        const ip1Btn = screen.getByRole('button', { name: 'Core 0' });
        const ip2Btn = screen.getByRole('button', { name: 'Core 1' });
        expect(ip1Btn).toHaveClass('text-neutral-800');
        expect(ip2Btn).toHaveClass('text-neutral-400', 'line-through');

        fireEvent.mouseEnter(ip1Btn);
        expect(onHoverChange).toHaveBeenCalledWith({ subsystemId: 'sub-1', ipId: 'ip-1' });
        fireEvent.mouseLeave(ip1Btn);
        expect(onHoverChange).toHaveBeenCalledWith({ subsystemId: 'sub-1' });

        fireEvent.click(ip1Btn);
        expect(onToggleIpDisabled).toHaveBeenCalledWith({ subsystemId: 'sub-1', ipId: 'ip-1' });

        fireEvent.contextMenu(ip1Btn);
        expect(onSelectIp).toHaveBeenCalledWith({ subsystemId: 'sub-1', ipId: 'ip-1' });

        // Rerender with ip-1 hovered and not selected -> applies backgroundColor style
        rerender(
            <SocLeftPanel
                formName="Atlas SoC"
                subsystems={sampleSubsystems}
                hovered={{ subsystemId: 'sub-1', ipId: 'ip-1' }}
                selected={null}
            />
        );

        const hoveredIpBtn = screen.getByRole('button', { name: 'Core 0' });
        expect(hoveredIpBtn).not.toHaveClass('hover:bg-neutral-100');
        expect(hoveredIpBtn.style.backgroundColor).not.toBe('');

        // Also click/contextMenu without callbacks to verify optional chaining
        fireEvent.click(hoveredIpBtn);
        fireEvent.contextMenu(hoveredIpBtn);
    });
});
