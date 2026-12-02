import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ArticleHeader } from '@/components/knowledge-base/ArticleHeader';
import { ArticleMeta } from '@/components/knowledge-base/ArticleMeta';
import { ArticleSection } from '@/components/knowledge-base/ArticleSection';
import { ArticleContent } from '@/components/knowledge-base/ArticleContent';
import { ArticlePage } from '@/components/knowledge-base/ArticlePage';
import { KnowledgeBaseSidebar } from '@/modules/knowledge-base/components/KnowledgeBaseSidebar';

jest.mock('@/components/layout/DashboardLayout', () => ({
  DashboardLayout: ({ children }: any) => <div data-testid="dashboard-layout">{children}</div>,
}));

jest.mock('next/navigation', () => ({
  usePathname: () => '/knowledge-base/article/dev-kit-overview',
}));

describe('Knowledge Base Components and Article Page', () => {
  describe('ArticleHeader', () => {
    it('renders breadcrumb items and action buttons', () => {
      render(
        <ArticleHeader breadcrumbs={['Knowledge Base', 'IP Processors', 'P8700']} />
      );

      expect(screen.getByText('Knowledge Base')).toBeInTheDocument();
      expect(screen.getByText('IP Processors')).toBeInTheDocument();
      expect(screen.getByText('P8700')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Share/i })).toBeInTheDocument();
    });
  });

  describe('ArticleMeta', () => {
    it('renders article title, author, views, and read time', () => {
      render(
        <ArticleMeta
          article={{
            title: 'Sample Article Title',
            author: 'Jane Doe',
            createdAt: 'May 25, 2025',
            readTime: '5min read',
            views: 120,
          }}
        />
      );

      expect(screen.getByText('Sample Article Title')).toBeInTheDocument();
      expect(screen.getByText(/Created by: Jane Doe/i)).toBeInTheDocument();
      expect(screen.getByText(/5min read/i)).toBeInTheDocument();
      expect(screen.getByText(/120 people viewed/i)).toBeInTheDocument();
    });
  });

  describe('ArticleSection', () => {
    it('renders section title, icon, and content', () => {
      render(
        <ArticleSection
          section={{
            title: 'Section 1',
            icon: '📦',
            content: <p>Section content details</p>,
          }}
        />
      );

      expect(screen.getByText('📦')).toBeInTheDocument();
      expect(screen.getByText('Section 1')).toBeInTheDocument();
      expect(screen.getByText('Section content details')).toBeInTheDocument();
    });
  });

  describe('ArticleContent', () => {
    it('renders sections and comment box', () => {
      render(
        <ArticleContent
          sections={[
            {
              title: 'Subsystem Architecture',
              icon: '🏗️',
              content: 'Details on architecture',
            },
          ]}
        />
      );

      expect(screen.getByText('Subsystem Architecture')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Like/i })).toBeInTheDocument();
      expect(screen.getByPlaceholderText('Write a comment...')).toBeInTheDocument();
    });
  });

  describe('ArticlePage', () => {
    it('renders full article page with sidebar and sections', () => {
      render(<ArticlePage slug={['dev-kit-overview']} />);

      expect(screen.getByTestId('dashboard-layout')).toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 1, name: /What's in the Box/i })
      ).toBeInTheDocument();
      expect(screen.getByText("What's Included in the Kit")).toBeInTheDocument();
      expect(screen.getByText('Tools & Software Ecosystem')).toBeInTheDocument();
    });
  });

  describe('KnowledgeBaseSidebar', () => {
    it('renders collapsible folders and files', async () => {
      render(<KnowledgeBaseSidebar />);

      expect(screen.getByText('For you')).toBeInTheDocument();
      expect(screen.getByText('IP Processors')).toBeInTheDocument();
      expect(screen.getByText('P8700 Series')).toBeInTheDocument();

      // Click folder to collapse/expand
      const p8700Folder = screen.getByText('P8700 Series');
      await userEvent.click(p8700Folder);
      // Click again
      await userEvent.click(p8700Folder);
    });
  });
});
