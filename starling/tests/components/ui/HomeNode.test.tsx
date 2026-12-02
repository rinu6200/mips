import React from 'react';
import { render, screen } from '@testing-library/react';
import HomeNode from '@/components/ui/FolderStructure/HomeNode';

describe('HomeNode', () => {
  it('renders home node correctly', () => {
    render(<HomeNode />);
    expect(screen.getByTestId('home-node')).toHaveTextContent('HOME');
  });
});

